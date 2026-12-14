// Formato del catálogo de ingresos (diseño estándar, renovado el 14/12/2026 con la estética
// de los catálogos de Mariela y la identidad de Cindy Mayorista).
// Misma estructura que el de Manager: hoja A4 vertical con 4 tarjetas (2 × 2) y en cada una
// el nombre arriba, la foto cuadrada, el código abajo a la izquierda y el precio en una píldora
// negra abajo a la derecha. Lo nuevo: encabezado con el logo y el título, tarjetas claras
// redondeadas sin borde negro, nombre en serif, detalles en naranja de marca (#e84e1b),
// precio "$ 10.000 + IVA" y pie con "Todos los precios + IVA", la web y el número de hoja.
// Genera el mismo diseño en PDF (jsPDF) y en PowerPoint (PptxGenJS, con formas y textos editables).
// Funciona igual en el navegador (window.CatalogoFormato) y en Node (require).
// items: [{ codigo, nombre, precio (número o null), foto (data URL o null), fotoAncho, fotoAlto, fotoFormato ("JPEG" | "PNG") }]
// items también puede traer url (la ficha en la web): con mostrarBoton sale el botón "VER EN LA WEB" y la foto queda con enlace.
// opciones: { mostrarPrecio (true), mostrarIva (true), mostrarBoton (true), titulo ("Catálogo de ingresos Mooving"), fecha (Date) }
(function (global) {
  'use strict';

  // ---------- Medidas (mm) ----------
  const HOJA = { ancho: 210, alto: 297 };
  const MARGEN = 12, ESPACIO = 6;
  const GRILLA = { y: 37, abajo: 281 };
  const TARJETA = { ancho: (HOJA.ancho - 2 * MARGEN - ESPACIO) / 2, alto: (GRILLA.abajo - GRILLA.y - ESPACIO) / 2 };
  const POR_HOJA = 4;
  const L = {
    pad: 4,                          // margen interno de la tarjeta
    nombreY: 4, nombreAlto: 13,      // zona del nombre (hasta 2 renglones)
    fotoY: 19,                       // panel blanco de la foto (cuadrado)
    fotoAire: 2,                     // aire entre el panel y la foto
    pieY: 110,                       // centro de la fila de código y precio
    pildoraAlto: 9,
  };
  L.fotoLado = TARJETA.ancho - 2 * L.pad;
  const LOGO = { ancho: 34, alto: 34 * 155 / 480, x: HOJA.ancho - MARGEN - 34, y: 13 };
  const COLORES = {
    naranja: 'E84E1B', tinta: '1D1D1B', gris: '8A817A', grisClaro: 'B8AFA8',
    tarjeta: 'F6F2EE', foto: 'FFFFFF', linea: 'E6DFD8', negro: '111111', blanco: 'FFFFFF',
  };
  const FUENTE_PPT = { serif: 'Georgia', sans: 'Arial' };

  const hojasDe = n => Math.max(1, Math.ceil(n / POR_HOJA));
  const posicion = i => {
    const k = i % POR_HOJA, col = k % 2, fila = Math.floor(k / 2);
    return { x: MARGEN + col * (TARJETA.ancho + ESPACIO), y: GRILLA.y + fila * (TARJETA.alto + ESPACIO) };
  };

  // "$ 10.000" (pesos argentinos, punto de miles)
  const textoPrecio = n => '$ ' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const tieneFoto = it => !!(it.foto && it.fotoAncho > 0 && it.fotoAlto > 0);
  // Con el botón "Ver en la web" el panel de la foto se achica de alto para hacerle lugar abajo
  const disposicion = op => op.mostrarBoton
    ? { fotoAlto: 72, pieY: 100, botonY: 106.5, botonAlto: 8.5 }
    : { fotoAlto: L.fotoLado, pieY: L.pieY };
  const urlValida = u => /^https?:\/\/\S+$/i.test(String(u || '').trim());
  // La foto entra entera dentro del panel (con aire), centrada
  function encajar(it, alto) {
    const aw = L.fotoLado - 2 * L.fotoAire, ah = alto - 2 * L.fotoAire, r = Math.min(aw / it.fotoAncho, ah / it.fotoAlto);
    const w = it.fotoAncho * r, h = it.fotoAlto * r;
    return { x: L.fotoAire + (aw - w) / 2, y: L.fotoAire + (ah - h) / 2, w, h };
  }

  // Los nombres vienen en mayúsculas desde el sistema: se pasan a "Tipo Título" para que lean
  // como los catálogos de Mariela. Si alguien lo escribió a mano con minúsculas, se respeta.
  const MINUSCULAS = new Set(['de', 'del', 'y', 'e', 'o', 'con', 'para', 'en', 'a', 'al', 'por', 'sin']); // los artículos (la, las, el) quedan: suelen ser parte de un nombre ("Las Guerreras")
  const SIGLAS = new Set(['PVC', 'USB', 'LED', 'EVA', 'ABS', 'XL', 'XXL', 'XS', 'TV', 'DTF', 'UV', 'PU', 'BT', 'MP3', 'MP4', 'HD', 'AFA', 'HJS', 'HJS.']);
  function nombreLindo(nombre) {
    const s = String(nombre || '').trim().replace(/\s+/g, ' ');
    if (!s || s !== s.toUpperCase() || !/[A-ZÁÉÍÓÚÑ]/.test(s)) return s;
    return s.split(' ').map((palabra, i) => palabra.split('-').map(p => {
      if (!p) return p;
      if (/\d/.test(p) || SIGLAS.has(p) || !/[AEIOUÁÉÍÓÚÜ]/.test(p)) return p; // 3X40, PVC, 2026
      const min = p.toLowerCase();
      if (i > 0 && MINUSCULAS.has(min)) return min;
      return min.charAt(0).toUpperCase() + min.slice(1);
    }).join('-')).join(' ');
  }

  // "Catálogo de ingresos Mooving" -> "Mooving" (el encabezado ya dice "Catálogo de ingresos")
  function tituloHoja(titulo) {
    const resto = String(titulo || '').replace(/^\s*cat[aá]logo\s+(de\s+)?(nuevos\s+)?ingresos\b[\s\-–·:]*/i, '').trim();
    return resto || 'Nuevos ingresos';
  }
  const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
  const textoMes = f => MESES[f.getMonth()] + ' ' + f.getFullYear();
  const dosCifras = n => String(n).padStart(2, '0');
  const textoHoja = (h, total) => `${dosCifras(h)} / ${dosCifras(total)}`;
  // Largo de la barra naranja del encabezado en la hoja h (desde 0): avance proporcional, con un mínimo para que se vea
  const anchoAvance = (h, total) => Math.max(18, (HOJA.ancho - 2 * MARGEN) * (h + 1) / total);

  function preparar(opciones) {
    const op = Object.assign({ mostrarPrecio: true, mostrarIva: true, mostrarBoton: true, titulo: '', fecha: new Date() }, opciones);
    op.D = disposicion(op);
    // Dos partes: el punto del medio se dibuja (no es un carácter, para que ningún visor lo cambie por otra letra)
    op.cabecera = ['CATÁLOGO DE INGRESOS', textoMes(op.fecha instanceof Date ? op.fecha : new Date(op.fecha))];
    op.tituloHoja = tituloHoja(op.titulo);
    op.pieIzq = op.mostrarPrecio && op.mostrarIva ? 'TODOS LOS PRECIOS + IVA' : '';
    return op;
  }

  // ---------- PDF ----------
  function crearPDF(jsPDF, items, opciones = {}) {
    const op = preparar(opciones);
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
    const rgb = hex => [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
    const relleno = h => doc.setFillColor(...rgb(h));
    const texto = h => doc.setTextColor(...rgb(h));
    const fuente = (familia, estilo, tam) => { doc.setFont(familia, estilo); doc.setFontSize(tam); };
    const total = hojasDe(items.length);

    // Achica la letra hasta que entre en el ancho
    const ajustar = (t, max, tam, min) => { let s = tam; doc.setFontSize(s); while (s > min && doc.getTextWidth(t) > max) doc.setFontSize(s -= 0.5); return s; };

    function cabeceraYPie(h) {
      // encabezado
      texto(COLORES.naranja); fuente('helvetica', 'bold', 7);
      const ancho1 = doc.getTextWidth(op.cabecera[0]) + 0.6 * op.cabecera[0].length;
      doc.text(op.cabecera[0], MARGEN, 15.5, { baseline: 'middle', charSpace: 0.6 });
      relleno(COLORES.naranja); doc.circle(MARGEN + ancho1 + 2, 15.45, 0.35, 'F');
      doc.text(op.cabecera[1], MARGEN + ancho1 + 4, 15.5, { baseline: 'middle', charSpace: 0.6 });
      texto(COLORES.tinta); fuente('times', 'bold', 24);
      ajustar(op.tituloHoja, LOGO.x - MARGEN - 8, 24, 14);
      doc.text(op.tituloHoja, MARGEN, 25, { baseline: 'alphabetic' });
      doc.addImage(LOGO_PNG, 'PNG', LOGO.x, LOGO.y, LOGO.ancho, LOGO.alto, 'logo-cindy');
      relleno(COLORES.linea); doc.rect(MARGEN, 30.6, HOJA.ancho - 2 * MARGEN, 0.3, 'F');
      // barra de avance: crece hacia la derecha en cada hoja (llena en la última)
      relleno(COLORES.naranja); doc.rect(MARGEN, 30.2, anchoAvance(h, total), 1.1, 'F');
      // pie
      relleno(COLORES.linea); doc.rect(MARGEN, 285.5, HOJA.ancho - 2 * MARGEN, 0.3, 'F');
      texto(COLORES.gris); fuente('helvetica', 'bold', 6.5);
      if (op.pieIzq) doc.text(op.pieIzq, MARGEN, 290.5, { baseline: 'middle', charSpace: 0.5 });
      doc.text('CINDYMAYORISTA.COM.AR', HOJA.ancho / 2, 290.5, { baseline: 'middle', align: 'center', charSpace: 0.5 });
      doc.text(textoHoja(h + 1, total), HOJA.ancho - MARGEN, 290.5, { baseline: 'middle', align: 'right', charSpace: 0.5 });
    }

    for (let h = 0; h < total; h++) {
      if (h > 0) doc.addPage();
      cabeceraYPie(h);
      items.slice(h * POR_HOJA, (h + 1) * POR_HOJA).forEach((it, k) => {
        const { x, y } = posicion(k);
        // tarjeta
        relleno(COLORES.tarjeta);
        doc.roundedRect(x, y, TARJETA.ancho, TARJETA.alto, 4, 4, 'F');
        // nombre (hasta 2 renglones, centrados en su zona)
        texto(COLORES.tinta); fuente('times', 'bold', 12.5);
        let renglones = doc.splitTextToSize(nombreLindo(it.nombre), TARJETA.ancho - 2 * L.pad - 2);
        if (renglones.length > 2) renglones = [renglones[0], renglones[1].replace(/\s*\S*$/, '') + '…'];
        const alto = 5.2, y0 = y + L.nombreY + L.nombreAlto / 2 - (renglones.length - 1) * alto / 2;
        renglones.forEach((r, n) => doc.text(r, x + L.pad + 1, y0 + n * alto, { baseline: 'middle' }));
        const D = op.D, pieY = y + D.pieY, url = urlValida(it.url) ? String(it.url).trim() : '';
        // foto
        relleno(COLORES.foto);
        doc.roundedRect(x + L.pad, y + L.fotoY, L.fotoLado, D.fotoAlto, 3, 3, 'F');
        if (tieneFoto(it)) {
          const p = encajar(it, D.fotoAlto);
          doc.addImage(it.foto, it.fotoFormato || 'JPEG', x + L.pad + p.x, y + L.fotoY + p.y, p.w, p.h);
        } else {
          texto(COLORES.grisClaro); fuente('helvetica', 'normal', 11);
          doc.text('Sin foto', x + L.pad + L.fotoLado / 2, y + L.fotoY + D.fotoAlto / 2, { align: 'center', baseline: 'middle' });
        }
        // la foto también lleva al artículo en la página
        if (op.mostrarBoton && url) doc.link(x + L.pad, y + L.fotoY, L.fotoLado, D.fotoAlto, { url });
        // código
        texto(COLORES.naranja); fuente('helvetica', 'bold', 6);
        doc.text('CÓD.', x + L.pad + 1, pieY - 2.6, { baseline: 'middle', charSpace: 0.6 });
        texto(COLORES.tinta); fuente('helvetica', 'bold', 10.5);
        doc.text(String(it.codigo), x + L.pad + 1, pieY + 1.6, { baseline: 'middle' });
        // botón naranja "VER EN LA WEB" con el enlace al artículo (solo si la página dio su dirección)
        if (op.mostrarBoton && url) {
          const bx = x + L.pad, by = y + D.botonY, bw = L.fotoLado, bh = D.botonAlto, cy = by + bh / 2;
          relleno(COLORES.naranja);
          doc.roundedRect(bx, by, bw, bh, bh / 2, bh / 2, 'F');
          texto(COLORES.blanco); fuente('helvetica', 'bold', 7.5);
          const t = 'VER EN LA WEB', wt = doc.getTextWidth(t) + 0.5 * t.length, tx = bx + bw / 2 - (wt + 5.2) / 2;
          doc.text(t, tx, cy + 0.2, { baseline: 'middle', charSpace: 0.5 });
          // flecha
          doc.setDrawColor(255, 255, 255); doc.setLineWidth(0.45); doc.setLineCap('round');
          const ax = tx + wt + 2.6;
          doc.line(ax, cy, ax + 2.6, cy);
          doc.line(ax + 1.5, cy - 1.1, ax + 2.6, cy); doc.line(ax + 1.5, cy + 1.1, ax + 2.6, cy);
          doc.link(bx, by, bw, bh, { url });
        }
        // precio: píldora negra redondeada, a la derecha
        if (op.mostrarPrecio && it.precio != null) {
          const t = textoPrecio(it.precio);
          fuente('helvetica', 'bold', 12.5); const wp = doc.getTextWidth(t);
          fuente('helvetica', 'bold', 6.5); const wi = op.mostrarIva ? doc.getTextWidth('+ IVA') + 1.6 : 0;
          const w = wp + wi + 9, px = x + TARJETA.ancho - L.pad - w, py = pieY - L.pildoraAlto / 2;
          relleno(COLORES.negro);
          doc.roundedRect(px, py, w, L.pildoraAlto, L.pildoraAlto / 2, L.pildoraAlto / 2, 'F');
          texto(COLORES.blanco); fuente('helvetica', 'bold', 12.5);
          doc.text(t, px + 4.5, pieY + 0.2, { baseline: 'middle' });
          if (op.mostrarIva) {
            texto(COLORES.naranja); fuente('helvetica', 'bold', 6.5);
            doc.text('+ IVA', px + 4.5 + wp + 1.6, pieY + 0.6, { baseline: 'middle' });
          }
        }
      });
    }
    return doc;
  }

  // ---------- PowerPoint ----------
  const pulg = mm => mm / 25.4;
  function crearPPTX(PptxGenJS, items, opciones = {}) {
    const op = preparar(opciones);
    const pptx = new PptxGenJS();
    pptx.defineLayout({ name: 'A4_VERTICAL', width: pulg(HOJA.ancho), height: pulg(HOJA.alto) });
    pptx.layout = 'A4_VERTICAL';
    const caja = (x, y, w, h) => ({ x: pulg(x), y: pulg(y), w: pulg(w), h: pulg(h) });
    const sinLinea = color => ({ fill: { color }, line: { color, width: 0 } });
    const total = hojasDe(items.length);
    const base = { margin: 0, valign: 'middle' };

    for (let h = 0; h < total; h++) {
      const slide = pptx.addSlide();
      slide.background = { color: 'FFFFFF' };
      // encabezado
      slide.addText([
        { text: op.cabecera[0] + '  ', options: { color: COLORES.naranja } },
        { text: '•', options: { color: COLORES.naranja, charSpacing: 0 } },
        { text: '  ' + op.cabecera[1], options: { color: COLORES.naranja } },
      ], { ...caja(MARGEN, 13, 120, 5), ...base, fontFace: FUENTE_PPT.sans, fontSize: 7, bold: true, color: COLORES.naranja, charSpacing: 1.7 });
      slide.addText(op.tituloHoja, { ...caja(MARGEN, 18.5, LOGO.x - MARGEN - 8, 10), ...base, fontFace: FUENTE_PPT.serif, fontSize: 24, bold: true, color: COLORES.tinta, fit: 'shrink' });
      slide.addImage({ data: LOGO_PNG, ...caja(LOGO.x, LOGO.y, LOGO.ancho, LOGO.alto) });
      slide.addShape(pptx.ShapeType.rect, { ...caja(MARGEN, 30.6, HOJA.ancho - 2 * MARGEN, 0.3), ...sinLinea(COLORES.linea) });
      slide.addShape(pptx.ShapeType.rect, { ...caja(MARGEN, 30.2, anchoAvance(h, total), 1.1), ...sinLinea(COLORES.naranja) });
      // pie
      slide.addShape(pptx.ShapeType.rect, { ...caja(MARGEN, 285.5, HOJA.ancho - 2 * MARGEN, 0.3), ...sinLinea(COLORES.linea) });
      const pie = { ...base, fontFace: FUENTE_PPT.sans, fontSize: 6.5, bold: true, color: COLORES.gris, charSpacing: 1.4 };
      if (op.pieIzq) slide.addText(op.pieIzq, { ...caja(MARGEN, 288, 60, 5), ...pie, align: 'left' });
      slide.addText('CINDYMAYORISTA.COM.AR', { ...caja(HOJA.ancho / 2 - 30, 288, 60, 5), ...pie, align: 'center' });
      slide.addText(textoHoja(h + 1, total), { ...caja(HOJA.ancho - MARGEN - 30, 288, 30, 5), ...pie, align: 'right' });

      items.slice(h * POR_HOJA, (h + 1) * POR_HOJA).forEach((it, k) => {
        const { x, y } = posicion(k);
        slide.addShape(pptx.ShapeType.roundRect, { ...caja(x, y, TARJETA.ancho, TARJETA.alto), ...sinLinea(COLORES.tarjeta), rectRadius: pulg(4) });
        slide.addText(nombreLindo(it.nombre), {
          ...caja(x + L.pad + 1, y + L.nombreY, TARJETA.ancho - 2 * L.pad - 2, L.nombreAlto), ...base, fontFace: FUENTE_PPT.serif, fontSize: 12.5, bold: true, color: COLORES.tinta, align: 'left', fit: 'shrink',
        });
        const D = op.D, pieY = y + D.pieY, url = urlValida(it.url) ? String(it.url).trim() : '';
        const enlace = op.mostrarBoton && url ? { hyperlink: { url, tooltip: 'Ver en cindymayorista.com.ar' } } : {};
        slide.addShape(pptx.ShapeType.roundRect, { ...caja(x + L.pad, y + L.fotoY, L.fotoLado, D.fotoAlto), ...sinLinea(COLORES.foto), rectRadius: pulg(3) });
        if (tieneFoto(it)) {
          const p = encajar(it, D.fotoAlto);
          slide.addImage({ data: it.foto, ...caja(x + L.pad + p.x, y + L.fotoY + p.y, p.w, p.h), ...enlace });
        } else {
          slide.addText('Sin foto', { ...caja(x + L.pad, y + L.fotoY, L.fotoLado, D.fotoAlto), ...base, fontFace: FUENTE_PPT.sans, fontSize: 11, color: COLORES.grisClaro, align: 'center' });
        }
        slide.addText([
          { text: 'CÓD.', options: { fontSize: 6, bold: true, color: COLORES.naranja, charSpacing: 1.7, breakLine: true } },
          { text: String(it.codigo), options: { fontSize: 10.5, bold: true, color: COLORES.tinta } },
        ], { ...caja(x + L.pad + 1, pieY - 5.5, 40, 11), ...base, fontFace: FUENTE_PPT.sans, align: 'left' });
        if (op.mostrarPrecio && it.precio != null) {
          const t = textoPrecio(it.precio);
          // ancho aproximado (Arial negrita): 0,62 del cuerpo por carácter
          const w = t.length * 12.5 * 0.352 * 0.6 + (op.mostrarIva ? 9 : 0) + 9;
          const px = x + TARJETA.ancho - L.pad - w, py = pieY - L.pildoraAlto / 2;
          slide.addShape(pptx.ShapeType.roundRect, { ...caja(px, py, w, L.pildoraAlto), ...sinLinea(COLORES.negro), rectRadius: pulg(L.pildoraAlto / 2) });
          const runs = [{ text: t, options: { fontSize: 12.5, bold: true, color: COLORES.blanco } }];
          if (op.mostrarIva) runs.push({ text: '  + IVA', options: { fontSize: 6.5, bold: true, color: COLORES.naranja } });
          slide.addText(runs, { ...caja(px, py, w, L.pildoraAlto), ...base, fontFace: FUENTE_PPT.sans, align: 'center' });
        }
        // botón naranja "VER EN LA WEB" con el enlace al artículo
        if (op.mostrarBoton && url) {
          slide.addText([{ text: 'VER EN LA WEB  →', options: { fontSize: 7.5, bold: true, color: COLORES.blanco, charSpacing: 1.4, ...enlace } }], {
            ...caja(x + L.pad, y + D.botonY, L.fotoLado, D.botonAlto), ...base, fontFace: FUENTE_PPT.sans, align: 'center',
            shape: pptx.ShapeType.roundRect, rectRadius: pulg(D.botonAlto / 2), fill: { color: COLORES.naranja }, line: { color: COLORES.naranja, width: 0 },
          });
        }
      });
    }
    return pptx;
  }

  // Logo de Cindy Mayorista (PNG 480 × 155 sobre blanco), del logo oficial usado en los catálogos de Mariela
  const LOGO_PNG = 'data:image/png;base64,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';

  const api = { crearPDF, crearPPTX, textoPrecio, anchoAvance, nombreLindo, tituloHoja, hojasDe, POR_HOJA, _medidas: { HOJA, TARJETA, L } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.CatalogoFormato = api;
})(typeof window !== 'undefined' ? window : globalThis);
