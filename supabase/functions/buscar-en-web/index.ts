// =====================================================================
//  Edge Function: revisa si los artículos ya están publicados en la web
//  de Cindy, para no cargarlos (ni escribir su descripción) dos veces.
//  La página no puede leer otro sitio (el navegador lo bloquea): lo hace
//  esta función, que además guarda el resultado en "articulos" (web_*),
//  columnas que los usuarios no pueden escribir.
//
//  POST { codigos: ["855338", "3M201", ...] }  (hasta 100 por pedido)
//  Solo para usuarios activos con rol admin o carga.
//  Cada resultado trae también el precio que muestra la tienda (precio, o null si no muestra).
//  Si el producto está publicado, lee además la descripción de su ficha y, solo si el artículo no tiene
//  descripción_web, la guarda (nunca pisa una existente; no marca "Descripción OK"). Devuelve
//  descripcion y descripcion_guardada (true si la escribió).
//  Si la ficha publicada trae foto real, marca la casilla "foto" del artículo (foto_marcada: true) para no
//  volver a comprobar si tiene imagen; solo agrega, nunca desmarca.
//  Con "imagenes": true además baja la foto de cada producto publicado (hasta 12 códigos por pedido)
//  y la devuelve en base64: el navegador no puede leer las fotos de la tienda (no permite otros sitios).
//  Con "Accept: text/event-stream" responde por SSE: un evento por código
//  apenas se revisa (la planilla los va mostrando); sin eso, JSON al final.
//
//  De dónde lee: si la función tiene los secretos TIENDANUBE_TOKEN (clave "a medida" de SOLO LECTURA, permiso
//  "Leer productos") y TIENDANUBE_STORE_ID, consulta la API de Tiendanube por SKU (rápido, sin scrapear). Sin
//  esos secretos lee la búsqueda pública de la tienda (https://www.cindymayorista.com.ar/search/?q=CODIGO; sin
//  descripción, que la web arma con JavaScript). Un producto cuenta como publicado solo si está visible.
//  Fotos en Odoo (opcional): con el secreto ODOO_API_KEY (y ODOO_URL si no es https://cindymayorista.odoo.com)
//  se pregunta a Odoo, por todos los códigos juntos, si cada producto existe, si tiene imagen y si ya está enlazado
//  a Tiendanube (resultado.odoo = { existe, con_foto, en_tn }). Si Odoo tiene imagen, se marca la casilla "Foto".
//
//  Criterio (el mismo que la skill descripciones-web-cindy):
//    publicado       → en la búsqueda aparece un producto con ese código idéntico
//    solo_variantes  → no está el código, pero sí sus variantes (3M201-GRE…)
//    no_esta         → ninguna de las dos
//  La búsqueda de la tienda también trae parecidos (buscar 8216 trae 148216):
//  por eso se compara el código exacto, nunca "hubo resultados".
// =====================================================================

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const MAX_CODIGOS = 100;
const MAX_CODIGOS_IMAGENES = 12;
const MAX_BYTES_IMAGEN = 3_000_000;
const EN_PARALELO = 4;          // para no cargar la tienda
const ESPERA_MAX_MS = 12000;
const CODIGO_VALIDO = /^[A-Za-z0-9.\-]{1,40}$/;

// ---------- Textos HTML ----------
const ENTIDADES: Record<string, string> = {
  amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ",
  aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", uuml: "ü",
  Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", Uuml: "Ü", deg: "°",
  bull: "•", times: "×", middot: "·", ndash: "–", mdash: "—", hellip: "…", ordm: "º", ordf: "ª", iexcl: "¡", iquest: "¿",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»", egrave: "è", agrave: "à", ccedil: "ç", euro: "€",
};
export function decodificar(texto: string): string {
  return texto
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&([a-zA-Z]+);/g, (m, e) => ENTIDADES[e] ?? m);
}

// ---------- Descripción del producto ----------
// La descripción viene en HTML libre (del campo description de Tiendanube): "&bull; texto<br />", <p>, <ul><li> o tablas
// Etiqueta/Valor pegadas de una planilla de proveedor. Se deja como las que cargan ellos: una línea por dato, con "• ".
const MAX_DESCRIPCION = 4000;
const textoPlano = (h: string) => decodificar(h.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

// El HTML libre de una descripción (campo description de Tiendanube) -> lista con "• "
export function limpiarDescripcion(fragmento: string): string {
  let t = (fragmento || "").replace(/<!--[\s\S]*?-->/g, "").replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, "");
  // Tablas Etiqueta (en negrita) / Valor -> "Etiqueta: valor"
  let etiqueta = "";
  t = t.replace(/<td\b[^>]*>([\s\S]*?)<\/td>/gi, (_, celda: string) => {
    const txt = textoPlano(celda);
    if (/<(strong|b)\b/i.test(celda)) { etiqueta = txt; return ""; }
    const salida = txt ? "\n" + (etiqueta ? etiqueta + ": " : "") + txt + "\n" : "";
    etiqueta = "";
    return salida;
  });
  t = t.replace(/<\s*br\s*\/?>|<\/(p|li|ul|ol|tr|div|h[1-6])>|<li\b[^>]*>/gi, "\n");
  const lineas = decodificar(t.replace(/<[^>]+>/g, " ")).split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim().replace(/^[•·\-*]\s*/, "").trim()).filter(Boolean);
  // "MEDIDAS:" y la línea siguiente van juntas
  const juntas: string[] = [];
  for (const l of lineas) {
    if (juntas.length && /:$/.test(juntas[juntas.length - 1])) juntas[juntas.length - 1] += " " + l; else juntas.push(l);
  }
  return juntas.map((l) => "• " + l).join("\n").slice(0, MAX_DESCRIPCION);
}

export type Resultado = { codigo: string; estado: "publicado" | "solo_variantes" | "no_esta"; url: string; nombre: string; imagen: string; precio: number | null };

// ---------- Lectura por API de Tiendanube (clave de solo lectura) ----------
export type VarianteTN = { sku?: string | null; price?: string | number | null; promotional_price?: string | number | null; image_id?: number | null };
export type ProductoTN = {
  id: number; name?: unknown; published?: boolean; canonical_url?: string; variants?: VarianteTN[];
  images?: { id: number; src: string; position?: number }[]; description?: unknown;
};
export type ResultadoTN = Resultado & { descripcionHtml: string };

// Los textos de Tiendanube vienen por idioma: { es: "…" }
const textoTN = (v: unknown): string =>
  typeof v === "string" ? v : v && typeof v === "object" ? String((v as Record<string, unknown>).es ?? Object.values(v)[0] ?? "") : "";

// El precio del catálogo: el promocional si hay, si no el de lista; null si no hay precio.
// Tiendanube guarda el precio CON IVA (ej. 57959 = 47900 x 1,21), y el catálogo de ingresos lo muestra "+IVA"
// como TiendaQuick (precio sin IVA): se divide por el IVA (21 %). Para dejarlo tal cual: secreto TIENDANUBE_IVA = 1.
export const IVA_TN = 1.21;
export function precioTN(v: VarianteTN | undefined, iva: number = IVA_TN): number | null {
  if (!v) return null;
  const n = Number(v.promotional_price) > 0 ? Number(v.promotional_price) : Number(v.price);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round((n / (iva > 0 ? iva : 1)) * 100) / 100;
}

// Misma regla que en TiendaQuick, por SKU: el código idéntico = publicado; solo sus variantes (CODIGO-XXX) = solo_variantes.
// Un producto oculto (published false) no cuenta. q= de la API busca también por nombre y por parte del SKU: se compara el SKU entero.
export function clasificarTN(codigo: string, productos: ProductoTN[], iva: number = IVA_TN): ResultadoTN {
  const buscado = codigo.toUpperCase();
  const visibles = productos.filter((p) => p.published !== false);
  const sku = (v: VarianteTN) => String(v.sku ?? "").toUpperCase();
  const armar = (p: ProductoTN, v: VarianteTN, estado: Resultado["estado"]): ResultadoTN => {
    const fotos = [...(p.images ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    const foto = fotos.find((i) => v.image_id && i.id === v.image_id) ?? fotos[0];
    return { codigo, estado, url: p.canonical_url ?? "", nombre: textoTN(p.name), imagen: foto?.src ?? "", precio: precioTN(v, iva), descripcionHtml: textoTN(p.description) };
  };
  for (const p of visibles) { const v = (p.variants ?? []).find((x) => sku(x) === buscado); if (v) return armar(p, v, "publicado"); }
  for (const p of visibles) { const v = (p.variants ?? []).find((x) => sku(x).startsWith(buscado + "-")); if (v) return armar(p, v, "solo_variantes"); }
  return { codigo, estado: "no_esta", url: "", nombre: "", imagen: "", precio: null, descripcionHtml: "" };
}

export type ConfigTN = { token: string; tiendaId: string; iva?: number };
const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

export async function revisarCodigoTN(codigo: string, cfg: ConfigTN, pedir: typeof fetch = fetch): Promise<ResultadoTN> {
  const url = `https://api.tiendanube.com/v1/${encodeURIComponent(cfg.tiendaId)}/products?q=${encodeURIComponent(codigo)}&per_page=30&fields=id,name,published,canonical_url,variants,images,description`;
  for (let intento = 0; ; intento++) {
    const ctrl = new AbortController();
    const corte = setTimeout(() => ctrl.abort(), ESPERA_MAX_MS);
    try {
      const r = await pedir(url, { signal: ctrl.signal, headers: { Authentication: "bearer " + cfg.token, "User-Agent": "Cindy-Compras (revision de catalogo)" } });
      // Límite de pedidos: se espera lo que indica la API y se reintenta (hasta 3 veces)
      if (r.status === 429 && intento < 3) { await esperar(Math.min(Number(r.headers.get("x-rate-limit-reset")) || 1000, 5000)); continue; }
      if (r.status === 401 || r.status === 403) throw new Error("Tiendanube rechazó la clave (revisá el secreto TIENDANUBE_TOKEN y que tenga el permiso Leer productos)");
      if (!r.ok) throw new Error("Tiendanube respondió " + r.status);
      const lista = await r.json();
      if (!Array.isArray(lista)) throw new Error("Tiendanube devolvió algo inesperado");
      return clasificarTN(codigo, lista as ProductoTN[], cfg.iva ?? IVA_TN);
    } finally { clearTimeout(corte); }
  }
}

// ---------- Lectura de la web pública de la tienda (Tiendanube): /search/?q=CODIGO ----------
// Sirve cuando la función no tiene la clave de la API. Cada producto de la búsqueda es una tarjeta con
// data-product-id y data-variants (JSON con el SKU, el precio, si se ve y la foto de cada variante).
// OJO: la búsqueda pública muestra productos "parecidos" o destacados aunque el código no exista (buscar
// NOEXISTE999 trae 12): por eso se compara el SKU entero, nunca "hubo resultados".
export type VarianteWeb = { sku: string; precio: number | null; visible: boolean; imagen: string };
export type TarjetaWeb = { id: string; nombre: string; url: string; imagen: string; variantes: VarianteWeb[] };

const absoluta = (u: string, base: string) => (!u ? "" : u.startsWith("//") ? "https:" + u : u.startsWith("/") ? base + u : u);

export function leerTarjetasWeb(html: string, base: string): TarjetaWeb[] {
  const tarjetas: TarjetaWeb[] = [];
  for (const trozo of html.split('data-product-id="').slice(1)) {
    const id = (trozo.match(/^(\d+)"/) || [])[1];
    if (!id) continue; // la plantilla vacía: data-product-id=""
    const cuerpo = trozo.slice(0, 15000);
    let variantes: VarianteWeb[] = [];
    const crudo = (cuerpo.match(/data-variants="([^"]*)"/) || [])[1];
    if (crudo) {
      try {
        variantes = (JSON.parse(decodificar(crudo)) as Record<string, unknown>[]).map((v) => {
          const n = Number(v.has_promotional_price ? v.promotional_price_number : v.price_number);
          return { sku: String(v.sku ?? "").trim(), precio: Number.isFinite(n) && n > 0 ? n : null, visible: v.is_visible !== false, imagen: absoluta(String(v.image_url ?? ""), base) };
        });
      } catch (_) { /* tarjeta sin variantes legibles: no se puede comparar el SKU */ }
    }
    tarjetas.push({
      id,
      nombre: decodificar((cuerpo.match(/\balt="([^"]+)"/) || [])[1] || ""),
      url: absoluta((cuerpo.match(/href="([^"]*\/productos\/[^"]*)"/) || [])[1] || "", base),
      imagen: variantes.find((v) => v.imagen)?.imagen || absoluta((cuerpo.match(/<img[^>]*\ssrc="([^"]+)"/) || [])[1] || "", base),
      variantes,
    });
  }
  return tarjetas;
}

// Misma regla de siempre, por SKU: idéntico = publicado; solo sus variantes (CODIGO-XXX) = solo_variantes.
// El precio de la web es con IVA: se divide por el IVA como en la API.
export function clasificarWeb(codigo: string, tarjetas: TarjetaWeb[], iva: number = IVA_TN): ResultadoTN {
  const buscado = codigo.toUpperCase();
  const sku = (v: VarianteWeb) => v.sku.toUpperCase();
  const armar = (t: TarjetaWeb, v: VarianteWeb, estado: Resultado["estado"]): ResultadoTN => ({
    codigo, estado, url: t.url, nombre: t.nombre, imagen: v.imagen || t.imagen,
    precio: v.precio == null ? null : Math.round((v.precio / (iva > 0 ? iva : 1)) * 100) / 100, descripcionHtml: "",
  });
  for (const t of tarjetas) { const v = t.variantes.find((x) => x.visible && sku(x) === buscado); if (v) return armar(t, v, "publicado"); }
  for (const t of tarjetas) { const v = t.variantes.find((x) => x.visible && sku(x).startsWith(buscado + "-")); if (v) return armar(t, v, "solo_variantes"); }
  return { codigo, estado: "no_esta", url: "", nombre: "", imagen: "", precio: null, descripcionHtml: "" };
}

export async function revisarCodigoWeb(codigo: string, base: string, iva: number = IVA_TN, pedir: typeof fetch = fetch): Promise<ResultadoTN> {
  const ctrl = new AbortController();
  const corte = setTimeout(() => ctrl.abort(), ESPERA_MAX_MS);
  try {
    const r = await pedir(base + "/search/?q=" + encodeURIComponent(codigo), {
      signal: ctrl.signal, headers: { "User-Agent": "Mozilla/5.0 (Cindy-Compras; revision de catalogo)", "Accept-Language": "es-AR" },
    });
    if (!r.ok) throw new Error("la tienda respondió " + r.status);
    const html = await r.text();
    if (!html.includes("</html>")) throw new Error("la página de búsqueda no cargó completa");
    return clasificarWeb(codigo, leerTarjetasWeb(html, base), iva);
  } finally { clearTimeout(corte); }
}

// ---------- Fotos y existencia en Odoo (API JSON-2, clave de solo lectura) ----------
// Una persona puede tener la foto en Odoo (de ahí pasa a la tienda) aunque todavía no esté publicada. Se pregunta por
// todos los códigos juntos (4 consultas por pedido, sin bajar ninguna imagen): "image_1920 != false" filtra en la base.
//   existe   -> hay un producto con ese código (default_code)
//   con_foto -> la variante o su plantilla tienen imagen
//   en_tn    -> la plantilla ya está enlazada a Tiendanube (id_tn)
export type ConfigOdoo = { url: string; clave: string };
export type InfoOdoo = { existe: boolean; con_foto: boolean; en_tn: boolean };

async function llamarOdoo(modelo: string, dominio: unknown[], campos: string[], cfg: ConfigOdoo, pedir: typeof fetch): Promise<Record<string, unknown>[]> {
  const ctrl = new AbortController();
  const corte = setTimeout(() => ctrl.abort(), ESPERA_MAX_MS);
  try {
    const r = await pedir(cfg.url.replace(/\/+$/, "") + "/json/2/" + modelo + "/search_read", {
      method: "POST", signal: ctrl.signal,
      headers: { Authorization: "bearer " + cfg.clave, "Content-Type": "application/json", "User-Agent": "Cindy-Compras (fotos en Odoo)" },
      body: JSON.stringify({ domain: dominio, fields: campos, limit: 2000 }),
    });
    if (r.status === 401 || r.status === 403) throw new Error("Odoo rechazó la clave (revisá el secreto ODOO_API_KEY: puede haber vencido)");
    if (!r.ok) throw new Error("Odoo respondió " + r.status);
    const lista = await r.json();
    if (!Array.isArray(lista)) throw new Error("Odoo devolvió algo inesperado");
    return lista as Record<string, unknown>[];
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") throw new Error("Odoo tardó demasiado en responder");
    throw e;
  } finally { clearTimeout(corte); }
}

export async function consultarOdoo(codigos: string[], cfg: ConfigOdoo, pedir: typeof fetch = fetch): Promise<Map<string, InfoOdoo>> {
  const salida = new Map<string, InfoOdoo>();
  if (!codigos.length) return salida;
  const variantes = await llamarOdoo("product.product", [["default_code", "in", codigos]], ["default_code", "product_tmpl_id"], cfg, pedir);
  const plantillas = [...new Set(variantes.map((v) => (Array.isArray(v.product_tmpl_id) ? Number(v.product_tmpl_id[0]) : NaN)).filter(Number.isFinite))];
  const [conFotoVariante, plantillasInfo, conFotoPlantilla] = await Promise.all([
    llamarOdoo("product.product", [["default_code", "in", codigos], ["image_variant_1920", "!=", false]], ["default_code"], cfg, pedir),
    plantillas.length ? llamarOdoo("product.template", [["id", "in", plantillas]], ["id", "id_tn"], cfg, pedir) : Promise.resolve([]),
    plantillas.length ? llamarOdoo("product.template", [["id", "in", plantillas], ["image_1920", "!=", false]], ["id"], cfg, pedir) : Promise.resolve([]),
  ]);
  const fotoVariante = new Set(conFotoVariante.map((v) => String(v.default_code ?? "").toUpperCase()));
  const fotoPlantilla = new Set(conFotoPlantilla.map((t) => Number(t.id)));
  const enTn = new Set(plantillasInfo.filter((t) => t.id_tn).map((t) => Number(t.id)));
  for (const v of variantes) {
    const codigo = String(v.default_code ?? "").toUpperCase();
    const tmpl = Array.isArray(v.product_tmpl_id) ? Number(v.product_tmpl_id[0]) : NaN;
    const previo = salida.get(codigo);
    // un código puede estar en más de un producto: alcanza con que uno tenga foto o esté en Tiendanube
    salida.set(codigo, {
      existe: true,
      con_foto: !!previo?.con_foto || fotoVariante.has(codigo) || fotoPlantilla.has(tmpl),
      en_tn: !!previo?.en_tn || enTn.has(tmpl),
    });
  }
  return salida;
}

// ¿La tarjeta trae una foto subida de verdad? Las fotos de producto de Tiendanube viven en
// https://dcdn-us.mitiendanube.com/stores/…/products/foto.jpg; cualquier otra cosa (relleno, vacío) no cuenta.
// (También se acepta la ruta de la tienda anterior, …/Model/Product/<id>/foto.jpg, por si queda algún dato viejo.)
export function tieneFotoReal(imagen: string): boolean {
  return /(^|\/)Model\/Product\/\d+\/[^\/]+\.(jpe?g|png|webp|gif)$/i.test(imagen || "")
    || /^https:\/\/[a-z0-9.-]*mitiendanube\.com\/stores\/.+\.(jpe?g|png|webp|gif)(\?.*)?$/i.test(imagen || "");
}

// La foto de la tienda: se prefiere el original (…/855338-1-1.jpg) y, si no está, la miniatura grande (thumb_01, webp)
export function urlsDeImagen(imagen: string, base: string): string[] {
  if (!imagen) return [];
  // Tiendanube: la API ya da la dirección completa de la foto
  if (/^https:\/\/[a-z0-9.-]*mitiendanube\.com\//i.test(imagen)) return [imagen];
  const abs = (p: string) => new URL(p, base + "/").href;
  const original = imagen.replace(/thumb_\d+_/, "").replace(/\.webp$/i, "");
  const grande = imagen.replace(/thumb_\d+_/, "thumb_01_");
  return [...new Set([abs(original), abs(grande)])];
}

function aBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export async function bajarImagen(imagen: string, base: string): Promise<{ tipo: string; base64: string } | null> {
  for (const u of urlsDeImagen(imagen, base)) {
    try {
      const r = await fetch(u, { headers: { "User-Agent": "Cindy-Compras/1.0 (catalogo)" } });
      const tipo = (r.headers.get("content-type") || "").split(";")[0].trim();
      if (!r.ok || !tipo.startsWith("image/")) continue;
      const bytes = new Uint8Array(await r.arrayBuffer());
      if (bytes.length && bytes.length <= MAX_BYTES_IMAGEN) return { tipo, base64: aBase64(bytes) };
    } catch (_) { /* se prueba con la siguiente */ }
  }
  return null;
}

// De a pocos en paralelo
async function enTandas<T, R>(lista: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const salida: R[] = new Array(lista.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, lista.length) }, async () => {
    while (i < lista.length) { const k = i++; salida[k] = await fn(lista[k]); }
  }));
  return salida;
}

// ---------- Servidor (solo en Supabase; en la PC se importan las funciones de arriba para probarlas) ----------
function respuesta(cuerpo: unknown, status = 200) {
  return new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

// deno-lint-ignore no-explicit-any
const D = (globalThis as any).Deno;
if (D && D.serve) {
  D.serve(async (req: Request) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
    if (req.method !== "POST") return respuesta({ error: "Método no permitido" }, 405);
    try {
      const { createClient } = await import("jsr:@supabase/supabase-js@2");
      const url = D.env.get("SUPABASE_URL");
      const service = D.env.get("SUPABASE_SERVICE_ROLE_KEY") || JSON.parse(D.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default;
      if (!service) throw new Error("La función no tiene la clave de servicio configurada");
      const tienda = (D.env.get("TIENDA_URL") || "https://www.cindymayorista.com.ar").replace(/\/+$/, "");
      const admin = createClient(url, service, { auth: { persistSession: false } });
      // Con la clave de Tiendanube se lee por API; sin ella, la búsqueda pública de la tienda (/search/?q=)
      const tnToken = (D.env.get("TIENDANUBE_TOKEN") ?? "").trim(), tnTienda = (D.env.get("TIENDANUBE_STORE_ID") ?? "").trim();
      const ivaTN = Number(D.env.get("TIENDANUBE_IVA")); // opcional; por defecto 1,21
      const tn: ConfigTN | null = tnToken && tnTienda ? { token: tnToken, tiendaId: tnTienda, iva: ivaTN > 0 ? ivaTN : IVA_TN } : null;

      // ¿Quién llama? Admin o carga, activo; con el login propio o con la cuenta Cindy (Clerk):
      // la base valida el token y mi_perfil() devuelve su perfil.
      const autorizacion = req.headers.get("Authorization") ?? "";
      if (!/^Bearer\s+\S+/.test(autorizacion)) return respuesta({ error: "Falta iniciar sesión" }, 401);
      const anon = D.env.get("SUPABASE_ANON_KEY") || JSON.parse(D.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}").default;
      const comoUsuario = createClient(url, anon, {
        global: { headers: { Authorization: autorizacion } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: filas, error: errSesion } = await comoUsuario.rpc("mi_perfil");
      const yo = Array.isArray(filas) ? filas[0] : null;
      if (errSesion || !yo) return respuesta({ error: "Sesión inválida o vencida. Volvé a ingresar." }, 401);
      if (!yo.activo || !["admin", "carga"].includes(yo.rol)) return respuesta({ error: "No tenés permiso para revisar en la web" }, 403);

      const body = await req.json().catch(() => ({}));
      const codigos = [...new Set((Array.isArray(body.codigos) ? body.codigos : []).map((c: unknown) => String(c ?? "").trim()))]
        .filter((c) => CODIGO_VALIDO.test(c as string)) as string[];
      if (!codigos.length) return respuesta({ error: "No hay códigos para revisar" }, 400);
      const conImagenes = body.imagenes === true;
      const tope = conImagenes ? MAX_CODIGOS_IMAGENES : MAX_CODIGOS;
      if (codigos.length > tope) return respuesta({ error: "Como mucho " + tope + " códigos por pedido" }, 400);

      // Fotos en Odoo (opcional): con el secreto ODOO_API_KEY se pregunta por todos los códigos juntos. Si Odoo falla,
      // la revisión sigue sin eso y cada resultado lo avisa en odoo_error.
      const odooClave = (D.env.get("ODOO_API_KEY") ?? "").trim();
      const odooCfg: ConfigOdoo | null = odooClave ? { url: (D.env.get("ODOO_URL") || "https://cindymayorista.odoo.com").trim(), clave: odooClave } : null;
      let odoo: Map<string, InfoOdoo> | null = null, odooError = "";
      const cargarOdoo = async () => {
        if (!odooCfg) return;
        try { odoo = await consultarOdoo(codigos, odooCfg); } catch (e) { odoo = null; odooError = e instanceof Error ? e.message : String(e); }
      };
      const iva = tn ? tn.iva ?? IVA_TN : (Number(D.env.get("TIENDANUBE_IVA")) > 0 ? Number(D.env.get("TIENDANUBE_IVA")) : IVA_TN);

      const revisar = async (codigo: string) => {
        try {
          const { descripcionHtml = "", ...r } = tn ? await revisarCodigoTN(codigo, tn) : await revisarCodigoWeb(codigo, tienda, iva);
          const { error } = await admin.from("articulos").update({
            web_estado: r.estado, web_revisado_en: new Date().toISOString(), web_url: r.url, web_nombre: r.nombre,
          }).eq("codigo", codigo);
          if (error) throw error;
          // Descripción: se toma de la ficha del producto y solo se guarda si el artículo todavía no tiene una
          // (nunca pisa lo escrito en el programa). Si falla, la revisión igual vale.
          let extra: { descripcion?: string; descripcion_guardada?: boolean; foto_marcada?: boolean; odoo?: InfoOdoo | null; odoo_error?: string } = {};
          const infoOdoo = odoo ? (odoo as Map<string, InfoOdoo>).get(codigo.toUpperCase()) ?? { existe: false, con_foto: false, en_tn: false } : null;
          if (odooCfg) extra = { odoo: infoOdoo, ...(odooError ? { odoo_error: odooError } : {}) };
          // Foto: si la ficha publicada trae una imagen real, o Odoo tiene imagen del producto, queda registrada en el
          // artículo (casilla "Foto") para no volver a comprobar si tiene imagen. Solo agrega: nunca desmarca una que ya estaba.
          if ((r.estado === "publicado" && tieneFotoReal(r.imagen)) || (infoOdoo && infoOdoo.con_foto)) {
            const { data, error: errFoto } = await admin.from("articulos").update({ foto: true }).eq("codigo", codigo).eq("foto", false).select("codigo");
            if (!errFoto && data && data.length) extra.foto_marcada = true;
          }
          if (r.estado === "publicado" && r.url) {
            const desc = limpiarDescripcion(descripcionHtml); // solo la API trae la descripción (la web la arma con JavaScript)
            if (desc) {
              const { data, error: errDesc } = await admin.from("articulos").update({ descripcion_web: desc })
                .eq("codigo", codigo).eq("descripcion_web", "").select("codigo");
              extra = { ...extra, descripcion: desc, descripcion_guardada: !errDesc && !!data && data.length > 0 };
            }
          }
          // Para el catálogo: la foto del producto (la lectura de la tienda ya la trae)
          if (conImagenes && r.estado !== "no_esta") return { ...r, ...extra, foto: await bajarImagen(r.imagen, tienda) };
          return { ...r, ...extra };
        } catch (e) {
          // Si la tienda no responde no se guarda nada: vale el resultado anterior
          return { codigo, estado: "error", url: "", nombre: "", imagen: "", precio: null, error: e instanceof Error ? e.message : String(e) };
        }
      };

      if (!(req.headers.get("Accept") ?? "").includes("text/event-stream")) {
        await cargarOdoo();
        return respuesta({ resultados: await enTandas(codigos, EN_PARALELO, revisar) });
      }
      // SSE: cada resultado sale apenas está; si la página corta (botón Detener), no se revisa el resto
      const enc = new TextEncoder();
      let cortado = false;
      const cuerpo = new ReadableStream({
        async start(ctrl) {
          const enviar = (texto: string) => { if (!cortado) try { ctrl.enqueue(enc.encode(texto)); } catch { cortado = true; } };
          enviar(": revisando\n\n");
          await cargarOdoo();
          await enTandas(codigos, EN_PARALELO, async (codigo) => {
            if (cortado) return null;
            const r = await revisar(codigo);
            enviar("data: " + JSON.stringify(r) + "\n\n");
            return r;
          });
          enviar("event: fin\ndata: {}\n\n");
          if (!cortado) ctrl.close();
        },
        cancel() { cortado = true; },
      });
      return new Response(cuerpo, { headers: { ...CORS, "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache" } });
    } catch (e) {
      return respuesta({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });
}
