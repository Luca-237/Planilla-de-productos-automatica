// Pruebas de la revisión en la web (función buscar-en-web). Node 24 lee el .ts directo (le saca los tipos).
// Sin internet: respuestas armadas con la misma forma que las reales (API y búsqueda pública de Tiendanube, API de Odoo).
// Con PROBAR_TIENDA=1 además consulta la búsqueda pública real; con PROBAR_TN=<archivo .env> la API de Tiendanube;
// con ODOO_PRUEBA_CLAVE=<clave> Odoo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodificar, urlsDeImagen, tieneFotoReal, limpiarDescripcion, clasificarTN, precioTN, revisarCodigoTN, leerTarjetasWeb, clasificarWeb, revisarCodigoWeb, consultarOdoo } from '../supabase/functions/buscar-en-web/index.ts';

test('decodifica las entidades de la tienda', () => {
  assert.equal(decodificar('C&oacute;digo &amp; Ni&ntilde;os &#176;'), 'Código & Niños °');
});

const ficha = (interior) => interior;
const leerDescripcion = (texto) => limpiarDescripcion(texto);

test('descripción: viñetas con <br> (como las que cargan ellos)', () => {
  assert.equal(leerDescripcion(ficha('<style type="text/css"><!--td {border: 1px solid #ccc;}-->\n</style>\n&bull; Marca y Modelo: Tascani, Neceser.<br />\n&bull; Medidas: 23 x 13 x 8,5 cm.   ')),
    '• Marca y Modelo: Tascani, Neceser.\n• Medidas: 23 x 13 x 8,5 cm.');
});

test('descripción: título y valor en la línea siguiente van juntos; entidades decodificadas', () => {
  assert.equal(leerDescripcion(ficha('MEDIDAS:<br />\n34&nbsp;cm de alto x&nbsp;44&nbsp;cm de ancho x&nbsp;15&nbsp;cm de profundidad       ')),
    '• MEDIDAS: 34 cm de alto x 44 cm de ancho x 15 cm de profundidad');
});

test('descripción: párrafos', () => {
  assert.equal(leerDescripcion(ficha('<p>Medidas: 22,5 &times; 31 &times; 9 cm.</p>\n\n<p>Materiales: Exterior: 100% PVC.</p>')),
    '• Medidas: 22,5 × 31 × 9 cm.\n• Materiales: Exterior: 100% PVC.');
});

test('descripción: listas con comentarios y atributos raros', () => {
  assert.equal(leerDescripcion(ficha('&nbsp;Incluye un rollo de papel pre-impreso con ilustraciones de tem&aacute;tica "Roar".<!--TgQPHd||[]--><!--TgQPHd||[]-->\n<ul>\n\t<li data-copy-service-computed-style="font-family: " google="" sans="">El set viene acompa&ntilde;ado de 6 marcadores.<!--TgQPHd||[]--></li>\n</ul>\n<ul><li>El rollo mide 30 cm de ancho.</li></ul>')),
    '• Incluye un rollo de papel pre-impreso con ilustraciones de temática "Roar".\n• El set viene acompañado de 6 marcadores.\n• El rollo mide 30 cm de ancho.');
});

test('descripción: tabla Etiqueta (negrita) / Valor', () => {
  const tabla = '<table><tbody><tr><td><strong>Color</strong></td></tr><tr><td>Gris/Azul</td></tr><tr><td><STRONG>Capacidad (Litros)</STRONG></td></tr><tr><td>35</td></tr></tbody></table>';
  assert.equal(leerDescripcion(ficha(tabla)), '• Color: Gris/Azul\n• Capacidad (Litros): 35');
});

test('descripción: vacía o solo estilos → texto vacío', () => {
  assert.equal(leerDescripcion(ficha('   \n  ')), '');
  assert.equal(leerDescripcion(ficha('<style>td{}</style>')), '');
});

test('descripción: no inventa viñetas dobles si ya vienen con "•" o "-"', () => {
  assert.equal(leerDescripcion(ficha('• Uno<br/>- Dos<br/>* Tres')), '• Uno\n• Dos\n• Tres');
});

test('foto real: solo cuenta la imagen subida de producto, no un relleno ni un vacío', () => {
  assert.equal(tieneFotoReal('mods/html/fil/Model/Product/64279/thumb_03_855338-1-1.jpg.webp'), true);
  assert.equal(tieneFotoReal('https://www.cindymayorista.com.ar/mods/html/fil/Model/Product/64279/855338-1-1.jpg'), true);
  assert.equal(tieneFotoReal(''), false);
  assert.equal(tieneFotoReal('images/sin-imagen.png'), false);
  assert.equal(tieneFotoReal('mods/html/fil/Model/Product/sin-foto.png'), false);
});

// ---------- Tiendanube (API de solo lectura) ----------
const prodTN = (extra = {}) => ({
  id: 1, name: { es: 'MOCHILA FLOW CHIMOLA' }, published: true, canonical_url: 'https://tienda.mitiendanube.com/productos/mochila-flow/',
  description: { es: '<ul>\n<li>Marca y Modelo: Chimola, Mochila Flow.</li>\n<li>Medidas: 41 x 32 x 13 cm.</li>\n</ul>' },
  variants: [{ sku: '3M201', price: '57959.00', promotional_price: null, image_id: null }, { sku: '3M201-CAM', price: '57959.00', promotional_price: null, image_id: 22 }],
  images: [{ id: 11, src: 'https://dcdn-us.mitiendanube.com/stores/008/128/903/products/uno-1024-1024.jpg', position: 1 }, { id: 22, src: 'https://dcdn-us.mitiendanube.com/stores/008/128/903/products/camel-1024-1024.jpg', position: 2 }],
  ...extra,
});

test('Tiendanube: SKU idéntico = publicado, con nombre, url, precio, foto y descripción', () => {
  const r = clasificarTN('3M201', [prodTN()]);
  assert.equal(r.estado, 'publicado');
  assert.equal(r.nombre, 'MOCHILA FLOW CHIMOLA');
  assert.equal(r.url, 'https://tienda.mitiendanube.com/productos/mochila-flow/');
  assert.equal(r.precio, 47900); // 57959 con IVA = 47900 + 21 %
  assert.equal(clasificarTN('3M201', [prodTN()], 1).precio, 57959); // TIENDANUBE_IVA=1: tal cual
  assert.match(r.imagen, /uno-1024/);
  assert.match(r.descripcionHtml, /<li>Marca y Modelo/);
});

test('Tiendanube: la variante pedida usa su propia foto; sin SKU idéntico pero con variantes = solo_variantes', () => {
  assert.match(clasificarTN('3M201-CAM', [prodTN()]).imagen, /camel-1024/);
  const soloVar = prodTN({ variants: [{ sku: '8216-ROJ', price: '100' }, { sku: '8216-AZU', price: '100' }] });
  assert.equal(clasificarTN('8216', [soloVar]).estado, 'solo_variantes');
});

test('Tiendanube: no confunde parecidos (q= trae 148216 al buscar 8216) ni cuenta productos ocultos', () => {
  const parecido = prodTN({ variants: [{ sku: '148216', price: '5' }] });
  assert.equal(clasificarTN('8216', [parecido]).estado, 'no_esta');
  assert.equal(clasificarTN('3M201', [prodTN({ published: false })]).estado, 'no_esta');
  assert.equal(clasificarTN('3m201', [prodTN()]).estado, 'publicado'); // mayúsculas no importan
  assert.equal(clasificarTN('X', []).estado, 'no_esta');
});

test('Tiendanube: precio promocional si hay; sin precio válido = null', () => {
  assert.equal(precioTN({ price: '1210', promotional_price: '968' }), 800);
  assert.equal(precioTN({ price: '1210', promotional_price: null }), 1000);
  assert.equal(precioTN({ price: '15728.79' }), 12999);
  assert.equal(precioTN({ price: '1000' }, 1), 1000);
  assert.equal(precioTN({ price: null }), null);
  assert.equal(precioTN({ price: '0' }), null);
  assert.equal(precioTN(undefined), null);
});

test('Tiendanube: la descripción HTML de la API queda como lista con "• "', () => {
  assert.equal(limpiarDescripcion('<ul>\n<li>Marca y Modelo: Chimola, Mochila Flow.</li>\n<li>Medidas: 41 x 32 x 13 cm.</li>\n</ul>'),
    '• Marca y Modelo: Chimola, Mochila Flow.\n• Medidas: 41 x 32 x 13 cm.');
  assert.equal(limpiarDescripcion('<p>Medidas: 22,5 &times; 31 &times; 9 cm.</p><p>Materiales: Exterior: 100% PVC.</p>'), '• Medidas: 22,5 × 31 × 9 cm.\n• Materiales: Exterior: 100% PVC.');
  assert.equal(limpiarDescripcion(''), '');
  assert.equal(limpiarDescripcion('<p> </p>'), '');
});

test('Tiendanube: la foto de la CDN cuenta como foto real y se baja tal cual', () => {
  const f = 'https://dcdn-us.mitiendanube.com/stores/008/128/903/products/35415-bb2d-1024-1024.jpg';
  assert.equal(tieneFotoReal(f), true);
  assert.equal(tieneFotoReal('https://otro-sitio.com/stores/1/products/a.jpg'), false);
  assert.deepEqual(urlsDeImagen(f, 'https://www.cindymayorista.com.ar'), [f]);
});

const respuestaFalsa = (status, cuerpo, cab = {}) => ({ status, ok: status >= 200 && status < 300, headers: { get: k => cab[k.toLowerCase()] ?? null }, json: async () => cuerpo });

test('Tiendanube: pide por q=, con la clave en el encabezado y solo los campos necesarios', async () => {
  let visto;
  const r = await revisarCodigoTN('3M201', { token: 'T0K3N', tiendaId: '123' }, async (url, init) => { visto = { url, init }; return respuestaFalsa(200, [prodTN()]); });
  assert.equal(r.estado, 'publicado');
  assert.match(visto.url, /^https:\/\/api\.tiendanube\.com\/v1\/123\/products\?q=3M201&per_page=30&fields=/);
  assert.equal(visto.init.headers.Authentication, 'bearer T0K3N');
  assert.equal(visto.init.method, undefined); // solo lectura: GET
});

test('Tiendanube: ante el límite de pedidos (429) espera y reintenta; con 401 explica el problema', async () => {
  let n = 0;
  const r = await revisarCodigoTN('3M201', { token: 'x', tiendaId: '1' }, async () => (++n === 1 ? respuestaFalsa(429, null, { 'x-rate-limit-reset': '5' }) : respuestaFalsa(200, [prodTN()])));
  assert.equal(n, 2);
  assert.equal(r.estado, 'publicado');
  await assert.rejects(revisarCodigoTN('A', { token: 'x', tiendaId: '1' }, async () => respuestaFalsa(401, {})), /rechazó la clave/);
  await assert.rejects(revisarCodigoTN('A', { token: 'x', tiendaId: '1' }, async () => respuestaFalsa(500, {})), /respondió 500/);
  await assert.rejects(revisarCodigoTN('A', { token: 'x', tiendaId: '1' }, async () => respuestaFalsa(200, { error: 1 })), /inesperado/);
});

test('Tiendanube real (solo con PROBAR_TN=1 y el archivo de la clave)', { skip: !process.env.PROBAR_TN && 'sin PROBAR_TN' }, async () => {
  const fs = await import('node:fs');
  const env = Object.fromEntries(fs.readFileSync(process.env.PROBAR_TN, 'utf8').split(/\r?\n/).filter(Boolean).map(l => l.split(/=(.*)/s).slice(0, 2)));
  const cfg = { token: env.TIENDANUBE_TOKEN, tiendaId: env.TIENDANUBE_STORE_ID };
  const res = await Promise.all(['167.5080.1', '3M267', '6203703', '3M201', 'NOEXISTE999'].map(c => revisarCodigoTN(c, cfg)));
  console.log(res.map(r => ({ c: r.codigo, e: r.estado, precio: r.precio, foto: tieneFotoReal(r.imagen), desc: limpiarDescripcion(r.descripcionHtml).slice(0, 60) })));
});

// ---------- Búsqueda pública de la tienda (Tiendanube): https://www.cindymayorista.com.ar/search/?q=CODIGO ----------
const BASE = 'https://www.cindymayorista.com.ar';
const escAttr = t => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
// Una tarjeta con la forma de la real: data-product-id, data-variants (JSON escapado), alt de la foto y link a /productos/…
const tarjetaWeb = (id, nombre, variantes, slug = 'producto-' + id) => {
  const data = variantes.map(v => ({ product_id: id, price_number: v.precio, has_promotional_price: !!v.promo, promotional_price_number: v.promo ?? null, stock: null,
    sku: v.sku, available: true, is_visible: v.visible ?? true, image: 1, image_url: v.imagen ?? `//dcdn-us.mitiendanube.com/stores/008/128/903/products/${id}-1024-1024.webp` }));
  return `<div class="js-item-product " data-product-type="list" data-product-id="${id}" data-store="product-item-${id}" data-variants="${escAttr(JSON.stringify(data))}">
    <a href="${BASE}/productos/${slug}/" title="${nombre}"><img class="product-item-image" alt="${escAttr(nombre)}" src="//dcdn-us.mitiendanube.com/stores/008/128/903/products/${id}-480-0.webp"></a></div>`;
};
const paginaWeb = (...t) => `<html><head><title>8143097 - Cindy Mayorista</title></head><body><div data-product-id="">plantilla vacía</div>${t.join('')}</body></html>`;

test('web: lee cada tarjeta con su nombre, link, foto y SKUs (la plantilla vacía no cuenta)', () => {
  const r = leerTarjetasWeb(paginaWeb(tarjetaWeb(371182730, 'INFLABLE SILLON "APOYAVASO" 102x94 CM', [{ sku: '8143097', precio: 24198.79 }])), BASE);
  assert.equal(r.length, 1);
  assert.equal(r[0].id, '371182730');
  assert.equal(r[0].nombre, 'INFLABLE SILLON "APOYAVASO" 102x94 CM');
  assert.equal(r[0].url, BASE + '/productos/producto-371182730/');
  assert.match(r[0].imagen, /^https:\/\/dcdn-us\.mitiendanube\.com\/stores\/008\/128\/903\/products\/371182730-1024-1024\.webp$/);
  assert.deepEqual(r[0].variantes.map(v => [v.sku, v.precio, v.visible]), [['8143097', 24198.79, true]]);
});

test('web: SKU idéntico = publicado, con el precio sin IVA y la foto real', () => {
  const r = clasificarWeb('8143097', leerTarjetasWeb(paginaWeb(tarjetaWeb(1, 'INFLABLE', [{ sku: '8143097', precio: 24198.79 }])), BASE));
  assert.equal(r.estado, 'publicado');
  assert.equal(r.precio, 19999); // 24198,79 con IVA = 19999 + 21 %
  assert.equal(r.nombre, 'INFLABLE');
  assert.equal(tieneFotoReal(r.imagen), true);
  assert.equal(clasificarWeb('8143097', leerTarjetasWeb(paginaWeb(tarjetaWeb(1, 'INFLABLE', [{ sku: '8143097', precio: 1000, promo: 800 }])), BASE), 1).precio, 800); // promoción, IVA = 1
});

test('web: la búsqueda pública trae "parecidos" aunque el código no exista: sin SKU idéntico = no está', () => {
  const doce = Array.from({ length: 12 }, (_, i) => tarjetaWeb(100 + i, 'OTRO ' + i, [{ sku: 'X' + i, precio: 1000 }]));
  assert.equal(clasificarWeb('NOEXISTE999', leerTarjetasWeb(paginaWeb(...doce), BASE)).estado, 'no_esta');
  // buscar 8216 trae 148216: no es el mismo código
  assert.equal(clasificarWeb('8216', leerTarjetasWeb(paginaWeb(tarjetaWeb(5, 'CARTERA', [{ sku: '148216', precio: 1000 }])), BASE)).estado, 'no_esta');
  assert.equal(clasificarWeb('X', []).estado, 'no_esta');
});

test('web: solo variantes (3M201-GRE) y variantes ocultas que no cuentan', () => {
  const pag = leerTarjetasWeb(paginaWeb(tarjetaWeb(7, 'MOCHILA', [{ sku: '3M201-GRE', precio: 1000 }, { sku: '3M201-PAL', precio: 1000 }])), BASE);
  assert.equal(clasificarWeb('3M201', pag).estado, 'solo_variantes');
  assert.equal(clasificarWeb('3m201-pal', pag).estado, 'publicado'); // mayúsculas no importan
  const oculta = leerTarjetasWeb(paginaWeb(tarjetaWeb(8, 'OCULTA', [{ sku: 'OC1', precio: 1000, visible: false }])), BASE);
  assert.equal(clasificarWeb('OC1', oculta).estado, 'no_esta');
});

test('web: pide /search/?q= (con el código codificado) y explica un error o una página cortada', async () => {
  let visto;
  const ok = await revisarCodigoWeb('167.5080.1', BASE, 1.21, async (url, init) => { visto = { url, init }; return { ok: true, status: 200, text: async () => paginaWeb(tarjetaWeb(9, 'BOLSO', [{ sku: '167.5080.1', precio: 15728.79 }])) }; });
  assert.equal(visto.url, BASE + '/search/?q=167.5080.1');
  assert.equal(visto.init.method, undefined); // GET
  assert.equal(ok.estado, 'publicado');
  assert.equal(ok.precio, 12999);
  await assert.rejects(revisarCodigoWeb('A', BASE, 1.21, async () => ({ ok: false, status: 503, text: async () => '' })), /respondió 503/);
  await assert.rejects(revisarCodigoWeb('A', BASE, 1.21, async () => ({ ok: true, status: 200, text: async () => '<html><body>corta' })), /no cargó completa/);
});

// ---------- Fotos y existencia en Odoo ----------
const respOdoo = datos => ({ ok: true, status: 200, json: async () => datos });
// Odoo falso: lo que contesta cada consulta según el modelo y si pide "con imagen"
const odooFalso = ({ variantes = [], variantesConFoto = [], plantillas = [], plantillasConFoto = [] }) => {
  const llamadas = [];
  const pedir = async (url, init) => {
    const cuerpo = JSON.parse(init.body);
    llamadas.push({ url, auth: init.headers.Authorization, dominio: cuerpo.domain, campos: cuerpo.fields });
    const conImagen = cuerpo.domain.some(c => Array.isArray(c) && String(c[0]).startsWith('image'));
    if (url.endsWith('/product.product/search_read')) return respOdoo(conImagen ? variantesConFoto : variantes);
    if (url.endsWith('/product.template/search_read')) return respOdoo(conImagen ? plantillasConFoto : plantillas);
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return { pedir, llamadas };
};
const CFG_ODOO = { url: 'https://cindymayorista.odoo.com/', clave: 'K3Y' };

test('Odoo: dice si el producto existe, si tiene foto (de la plantilla o de la variante) y si ya está en Tiendanube', async () => {
  const { pedir, llamadas } = odooFalso({
    variantes: [{ default_code: '3M267', product_tmpl_id: [10, 'X'] }, { default_code: '3M201-CAM', product_tmpl_id: [20, 'Y'] }, { default_code: 'SINFOTO', product_tmpl_id: [30, 'Z'] }, { default_code: 'SOLOVAR', product_tmpl_id: [40, 'W'] }],
    variantesConFoto: [{ default_code: 'SOLOVAR' }],
    plantillas: [{ id: 10, id_tn: '371' }, { id: 20, id_tn: '372' }, { id: 30, id_tn: false }, { id: 40, id_tn: false }],
    plantillasConFoto: [{ id: 10 }, { id: 20 }],
  });
  const r = await consultarOdoo(['3M267', '3M201-CAM', 'SINFOTO', 'SOLOVAR', 'NOESTA'], CFG_ODOO, pedir);
  assert.deepEqual(r.get('3M267'), { existe: true, con_foto: true, en_tn: true });
  assert.deepEqual(r.get('3M201-CAM'), { existe: true, con_foto: true, en_tn: true });
  assert.deepEqual(r.get('SINFOTO'), { existe: true, con_foto: false, en_tn: false });
  assert.deepEqual(r.get('SOLOVAR'), { existe: true, con_foto: true, en_tn: false }); // la foto está en la variante
  assert.equal(r.has('NOESTA'), false);
  // solo lectura, con la clave en el encabezado y sin bajar ninguna imagen (solo ids y códigos)
  assert.equal(llamadas.length, 4);
  assert.ok(llamadas.every(l => l.url.startsWith('https://cindymayorista.odoo.com/json/2/') && l.auth === 'bearer K3Y'));
  assert.ok(llamadas.every(l => l.campos.every(c => !c.startsWith('image'))));
  assert.deepEqual(llamadas[0].dominio, [['default_code', 'in', ['3M267', '3M201-CAM', 'SINFOTO', 'SOLOVAR', 'NOESTA']]]);
});

test('Odoo: sin códigos no consulta; ninguno encontrado no pide plantillas; el mismo código en dos productos alcanza con que uno tenga foto', async () => {
  const sinNada = odooFalso({});
  assert.equal((await consultarOdoo([], CFG_ODOO, sinNada.pedir)).size, 0);
  assert.equal(sinNada.llamadas.length, 0);
  const ninguno = odooFalso({});
  assert.equal((await consultarOdoo(['A'], CFG_ODOO, ninguno.pedir)).size, 0);
  assert.equal(ninguno.llamadas.length, 2, 'variantes y variantes con foto; sin plantillas no se pregunta por plantillas');
  const doble = odooFalso({ variantes: [{ default_code: 'D1', product_tmpl_id: [1, 'a'] }, { default_code: 'D1', product_tmpl_id: [2, 'b'] }],
    plantillas: [{ id: 1, id_tn: false }, { id: 2, id_tn: '5' }], plantillasConFoto: [{ id: 2 }] });
  assert.deepEqual((await consultarOdoo(['D1'], CFG_ODOO, doble.pedir)).get('D1'), { existe: true, con_foto: true, en_tn: true });
});

test('Odoo: una clave rechazada o un error se explican', async () => {
  await assert.rejects(consultarOdoo(['A'], CFG_ODOO, async () => ({ ok: false, status: 401, json: async () => ({}) })), /rechazó la clave/);
  await assert.rejects(consultarOdoo(['A'], CFG_ODOO, async () => ({ ok: false, status: 500, json: async () => ({}) })), /respondió 500/);
  await assert.rejects(consultarOdoo(['A'], CFG_ODOO, async () => respOdoo({ error: 1 })), /inesperado/);
});

test('búsqueda pública real (solo con PROBAR_TIENDA=1)', { skip: !process.env.PROBAR_TIENDA && 'sin PROBAR_TIENDA' }, async () => {
  const [a, b, c] = await Promise.all(['8143097', '3M201', 'NOEXISTE999'].map(x => revisarCodigoWeb(x, BASE)));
  assert.equal(a.estado, 'publicado');
  assert.equal(b.estado, 'publicado');
  assert.equal(c.estado, 'no_esta');
  console.log(JSON.stringify([a, b, c], null, 1));
});

test('Odoo real (solo con ODOO_PRUEBA_CLAVE)', { skip: !process.env.ODOO_PRUEBA_CLAVE && 'sin ODOO_PRUEBA_CLAVE' }, async () => {
  const r = await consultarOdoo(['8143097', '3M267', 'NOEXISTE999'], { url: 'https://cindymayorista.odoo.com', clave: process.env.ODOO_PRUEBA_CLAVE });
  assert.equal(r.get('8143097').existe, true);
  assert.equal(r.has('NOEXISTE999'), false);
  console.log(JSON.stringify([...r.entries()]));
});
