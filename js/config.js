// =====================================================================
//  Conexión con Supabase. Estos dos valores son PÚBLICOS (van en el
//  navegador de todos modos): lo que protege los datos son los permisos
//  de la base (RLS). La clave "secret"/"service_role" NUNCA va acá.
//  Paso a paso en SUPABASE-SETUP.md.
// =====================================================================
window.COMPRAS_CONFIG = {
  supabaseUrl: "https://bghjltwkkxnxjypuuvnu.supabase.co",
  supabaseKey: "sb_publishable_m1ynuJ4ZVIvsYf5fpl0aMw_800yQi8i",   // clave "publishable"
  // "antonella" -> "antonella@compras.cindymayorista.com.ar" (no hace falta que el email exista)
  dominioUsuarios: "compras.cindymayorista.com.ar",
  // Nombre con el que quedó publicada la Edge Function de usuarios
  funcionUsuarios: "admin-usuarios",
  // A partir de cuántos días sin llegar una línea se marca en rojo
  diasAlerta: 15,
  // Caché en el navegador: durante frescoSegundos no se consulta la base; pasado ese tiempo, las pantallas que
  // lo permiten muestran lo guardado al instante y lo renuevan por atrás (hasta maxHoras de antigüedad)
  cache: { frescoSegundos: 60, maxHoras: 168 },
  // "Revisar en la web": de a cuántos artículos y cuántos segundos de pausa entre un lote y el siguiente
  // (para no cargar la tienda ni la función). Con la API de Tiendanube alcanza con lotes de 50 y 2 segundos
  // (la función acepta hasta 100 por pedido; el catálogo, que baja fotos, usa como mucho 12 por pedido).
  revisionWeb: { lote: 50, esperaSegundos: 2 },
  // Búsqueda de un artículo en la web de Cindy (botón junto a la descripción). {codigo} se reemplaza solo.
  // La tienda ya es Tiendanube: la búsqueda pública es /search/?q=CODIGO (ej. https://www.cindymayorista.com.ar/search/?q=8143097)
  urlBusquedaWeb: "https://www.cindymayorista.com.ar/search/?q={codigo}",
  // Cuenta Cindy (Clerk). Clave publicable (pk_live_... o pk_test_...), no es secreta.
  // Vacía = solo el login propio.
  clerkPublishableKey: "pk_test_bmljZS1hcmFjaG5pZC04ODY0LmNsZXJrLmFjY291bnRzLmRldiQ",
};
