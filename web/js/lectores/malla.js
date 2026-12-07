// Lector del PDF "Estructura curricular / PREQ" de NOVA: materias por nivel y sus prerrequisitos.
//
// Función pura sobre los items de texto de cada página (los mismos que usa el lector de notas).
// Columnas, por la x de cada palabra respecto al encabezado de la tabla:
//   Cod. Leg | Código (p.ej. CCBI-00029) | Curso (nombre, puede ocupar varias líneas)
//   | ACD APE AA Cred/Hor (cifras) | Prerrequisitos (PR: CÓDIGO / nombre Y CÓDIGO / nombre ...).
// Una materia empieza en la línea que trae un código en la columna Código; las líneas siguientes
// sin código continúan su nombre o su texto de prerrequisitos.

import { cargarPdfjs, extraerPaginas, lineas, palabrasDePagina } from "./pdf.js";

const RE_CODIGO = /^[A-Z]{3,5}-\d{4,6}$/;
const RE_CODIGO_TEXTO = /\b([A-Z]{3,5})-\s*(\d{4,6})\b/g;
const RE_CIFRA = /^\d+\.\d+$/;
const RE_NIVEL = /Nivel\s+(\d+)\s*$/;
const RE_CORTE = /^(Tipo:|Fuente:|Usuario:|Fecha:|Total\b|Cod\.|ACD\b|Nro\.|Cod-Mat)/;

// Posiciones de columna por defecto (pt), tomadas del reporte de NOVA; se ajustan con el encabezado.
// `prerreq` solo limita dónde puede haber cifras: todo lo que no es cifra a la derecha de `cifras` es prerrequisito.
const DEF = { codigo: 69, curso: 130, cifras: 228, prerreq: 315 };

function columnas(lineasPag) {
  const c = { ...DEF };
  for (const l of lineasPag) {
    const t = l.map((w) => w.text).join(" ");
    if (/C.digo/.test(t) && /Curso/.test(t)) {
      const cod = l.find((w) => /^C.digo$/.test(w.text));
      const cur = l.find((w) => w.text === "Curso");
      if (cod) c.codigo = cod.x0 - 15;
      if (cur) c.curso = cur.x0;
    }
    const acd = l.find((w) => w.text === "ACD");
    const ch = l.find((w) => w.text === "Cred/Hor");
    if (acd) c.cifras = acd.x0 - 8;
    if (ch) c.prerreq = ch.x0 + 18; // las cifras de Cred/Hor empiezan cerca de su encabezado
  }
  return c;
}

const limpiarNombre = (s) => s.replace(/\s+/g, " ").replace(/(\p{L})- (\p{L})/gu, "$1-$2").replace(/\s*-\s*GRUPO:\s*\d+\s*$/i, "").trim();

// Códigos de prerrequisito en orden, sin repetir. Solo la parte "PR:" (los correquisitos "CR:" no cuentan).
export function codigosPrerrequisito(texto) {
  const t = String(texto ?? "").replace(/\s+/g, " ");
  const pr = t.split(/\bCR:/)[0];
  const out = [];
  for (const m of pr.matchAll(RE_CODIGO_TEXTO)) {
    const c = `${m[1]}-${m[2]}`;
    if (!out.includes(c)) out.push(c);
  }
  return out;
}

export function parsearMalla(paginas) {
  const avisos = [];
  const materias = [];
  let programa = "";
  let malla = "";
  let nivel = null;
  let actual = null;

  for (const pag of paginas) {
    const ls = lineas(palabrasDePagina(pag.items, pag.alto));
    const col = columnas(ls);
    for (const l of ls) {
      const texto = l.map((w) => w.text).join(" ");
      if (/^Program\s?a:/.test(texto)) { programa = texto.replace(/^Program\s?a:\s*/, "").trim(); continue; }
      if (/^Malla:/.test(texto)) { malla = texto.replace(/^Malla:\s*/, "").trim(); continue; }
      const mn = texto.match(RE_NIVEL);
      if (mn && l[0].x0 < col.codigo) { nivel = Number(mn[1]); actual = null; continue; }
      if (RE_CORTE.test(texto)) { actual = null; continue; }

      const cod = l.find((w) => RE_CODIGO.test(w.text) && w.x0 >= col.codigo - 10 && w.x0 < col.curso - 2);
      if (cod) {
        actual = { curso_id: cod.text, nivel, nombre: [], cifras: [], prerreq: [] };
        materias.push(actual);
      }
      if (!actual) continue;
      for (const w of l) {
        if (w === cod) continue;
        if (w.x0 >= col.cifras - 2) {
          // Columna de cifras (ACD APE AA Cred/Hor) y, a su derecha, el texto de prerrequisitos.
          if (RE_CIFRA.test(w.text) && w.x0 < col.prerreq && actual.cifras.length < 4) actual.cifras.push(Number(w.text));
          else actual.prerreq.push(w.text);
        } else if (w.x0 >= col.curso - 4) actual.nombre.push(w.text);
      }
    }
  }

  const ids = new Set(materias.map((m) => m.curso_id));
  const externos = new Set();
  const pares = [];
  const salida = materias.map((m) => {
    const texto = m.prerreq.join(" ").replace(/\s+/g, " ").trim();
    const cods = codigosPrerrequisito(texto);
    if (/\)\s*O\s*\(|\s[OU]\s+[A-Z]{3,5}-/.test(texto)) avisos.push(`${m.curso_id}: los prerrequisitos tienen una alternativa ("O"). Se toman todos como obligatorios.`);
    const internos = [];
    for (const c of cods) {
      if (c === m.curso_id) continue;
      if (ids.has(c)) { internos.push(c); pares.push({ de: c, a: m.curso_id }); } else externos.add(c);
    }
    return {
      curso_id: m.curso_id,
      curso: limpiarNombre(m.nombre.join(" ")),
      nivel: m.nivel,
      creditos: m.cifras.length >= 4 ? m.cifras[3] : null,
      prerrequisitos: internos,
      prerrequisitos_texto: texto.replace(/^PR:\s*/, ""),
    };
  });

  if (!salida.length) avisos.push("No se encontraron materias. ¿Es el reporte de estructura curricular con prerrequisitos de NOVA?");
  const sinNivel = salida.filter((m) => m.nivel === null).length;
  if (sinNivel) avisos.push(`${sinNivel} materias sin nivel reconocido.`);
  const repetidas = salida.length - ids.size;
  if (repetidas > 0) avisos.push(`${repetidas} códigos de materia aparecen más de una vez.`);
  if (externos.size) avisos.push(`Prerrequisitos fuera de la malla (se dan por cumplidos): ${[...externos].join(", ")}.`);
  const niveles = [...new Set(salida.map((m) => m.nivel).filter((n) => n !== null))].sort((a, b) => a - b);
  return { programa, malla, materias: salida, pares, externos: [...externos], niveles, avisos };
}

export async function leerMallaPdf(buffer, lib) {
  const l = lib ?? (await cargarPdfjs());
  return parsearMalla(await extraerPaginas(l, buffer));
}
