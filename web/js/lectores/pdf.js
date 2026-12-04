// Lector del PDF "Calificaciones con pesos por grupo" de NOVA (port de lectores/pdf_nova.py).
//
// El parser es una función pura: recibe los items de texto de cada página
// ({ str, x, y, w } en coordenadas PDF, y hacia arriba) y no toca el DOM ni pdf.js.
// Cada número se asigna a la columna cuyo encabezado ("/100", "/25", ..., "Final")
// tiene el borde derecho (x1) más cercano, porque las cifras van alineadas a la derecha.

import { COMP, completarComponentes, finalizar, infoFilas, limpiarDocente, separarEstudiante } from "./normalizar.js";

export const PDFJS_VERSION = "4.4.168";
export const PDFJS_URL = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.min.mjs`;
export const PDFJS_WORKER = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.worker.min.mjs`;

const ORDEN_COLS = ["AI100", "AI25", "EI100", "EI20", "AII100", "AII25", "EF100", "EF30"];
const RE_NUM = /^-?\d+(?:\.\d+)?$/;
const RE_CED = /^\d{6,13}$/;
const RE_COD = /^-?C\d+$/;
const RE_CURSO = /^Curso:\s*(\S+)\s+(.*?)\s+NRC:\s*(\S+)\s+Grupo:\s*(.*)$/;
const RE_DOC = /^Docente:\s*(.*?)\s*Es Calificable:\s*(\w+)/;
const RE_FILA_TEXTO = /^\d+\s+.+?\s+\d{6,13}\s+.+?-\s*C\d+/;
const RE_ENCABEZADO = /^#\s.*Program\s?a/; // pdf.js a veces parte "Programa" en "Program a"
const TOL_X = 16.0; // distancia máxima (pt) entre el x1 de un número y el de su encabezado

// Items de pdf.js -> palabras con x0, x1 y top (hacia abajo), separando por espacios.
export function palabrasDePagina(items, alto) {
  const out = [];
  for (const it of items) {
    const str = it.str ?? "";
    if (!str.trim()) continue;
    const largo = str.length;
    const re = /\S+/g;
    let m;
    while ((m = re.exec(str))) {
      out.push({
        text: m[0],
        x0: it.x + (it.w * m.index) / largo,
        x1: it.x + (it.w * (m.index + m[0].length)) / largo,
        top: alto - it.y,
      });
    }
  }
  return out;
}

// Agrupa palabras en líneas por coordenada 'top'.
export function lineas(words, tol = 3.0) {
  const ord = [...words].sort((a, b) => a.top - b.top || a.x0 - b.x0);
  const res = [];
  let topRef = null;
  for (const w of ord) {
    if (topRef === null || Math.abs(w.top - topRef) > tol) {
      res.push([w]);
      topRef = w.top;
    } else res[res.length - 1].push(w);
  }
  return res.map((l) => l.sort((a, b) => a.x0 - b.x0));
}

const textoLinea = (l) => l.map((w) => w.text).join(" ");

// Lee '/100 /25 /100 /20 /100 /25 /100 /30 Final' y devuelve { col: x1 }.
function parseColumnas(linea) {
  const sl = linea.filter((w) => w.text.startsWith("/"));
  const fin = linea.filter((w) => w.text === "Final");
  if (!sl.length && !fin.length) return null;
  const cols = {};
  if (sl.length === ORDEN_COLS.length) ORDEN_COLS.forEach((n, i) => (cols[n] = sl[i].x1));
  else if (sl.length) cols._incompleto = true;
  if (fin.length) cols.NF = fin[fin.length - 1].x1;
  return cols;
}

// Interpreta una fila de estudiante; null si la línea no lo es.
function parseFila(linea) {
  if (linea.length < 5 || !/^\d+$/.test(linea[0].text)) return null;
  let idxCed = -1;
  for (let i = 2; i < linea.length; i++) if (RE_CED.test(linea[i].text)) { idxCed = i; break; }
  if (idxCed < 0) return null;
  let idxCod = -1;
  for (let i = idxCed + 1; i < linea.length; i++) if (RE_COD.test(linea[i].text)) { idxCod = i; break; }
  if (idxCod < 0) return null;
  const nombreTxt = linea.slice(idxCed + 1, idxCod + 1).map((w) => w.text).join(" ");
  const resto = linea.slice(idxCod + 1);
  const nums = resto.filter((w) => RE_NUM.test(w.text));
  const estado = resto.filter((w) => !RE_NUM.test(w.text)).map((w) => w.text).join(" ");
  const [nombre, codigo] = separarEstudiante(nombreTxt.replace("-C", "- C"));
  return {
    orden: Number(linea[0].text),
    programa: linea.slice(1, idxCed).map((w) => w.text).join(" "),
    cedula: linea[idxCed].text,
    estudiante: nombre,
    codigo,
    nums,
    estado: estado.trim(),
  };
}

// Asigna cada número a la columna con x1 más cercano.
function asignar(nums, cols, avisos, ctx) {
  const vals = {};
  for (const w of nums) {
    let mejor = null;
    let dist = 1e9;
    for (const [nombre, x1] of Object.entries(cols)) {
      if (nombre.startsWith("_")) continue;
      const d = Math.abs(w.x1 - x1);
      if (d < dist) { mejor = nombre; dist = d; }
    }
    if (mejor === null || dist > TOL_X) {
      avisos.push(`${ctx}: número ${w.text} sin columna reconocible (x1=${w.x1.toFixed(0)}).`);
      continue;
    }
    if (mejor in vals) avisos.push(`${ctx}: dos números en la columna ${mejor}.`);
    vals[mejor] = Number(w.text);
  }
  return vals;
}

// paginas: [{ alto, items: [{ str, x, y, w }] }]
export function parsearPaginas(paginas, { validar = true } = {}) {
  const avisos = [];
  const filas = [];
  let periodo = "";
  let curso = null;
  let cols = null;
  const conteoTexto = new Map(); // "nrc|grupo" -> filas por texto plano
  let totalTexto = 0;
  let nrcAlt = null;

  paginas.forEach((pag, idx) => {
    const npag = idx + 1;
    let colsPag = null;
    for (const linea of lineas(palabrasDePagina(pag.items, pag.alto))) {
      const t = textoLinea(linea);
      if (validar) {
        const mm = RE_CURSO.exec(t);
        if (mm) nrcAlt = `${mm[3]}|${mm[4].trim()}`;
        else if (RE_FILA_TEXTO.test(t) && nrcAlt !== null) {
          conteoTexto.set(nrcAlt, (conteoTexto.get(nrcAlt) ?? 0) + 1);
          totalTexto++;
        }
      }
      if (t.startsWith("Periodo:")) { periodo = t.split(":").slice(1).join(":").trim(); continue; }
      let m = RE_CURSO.exec(t);
      if (m) {
        curso = { curso_id: m[1], curso: m[2].trim(), nrc: m[3], grupo: m[4].trim(), docente: "", calificable: true };
        continue;
      }
      if (t.startsWith("Curso:")) { avisos.push(`Pág. ${npag}: línea de curso no reconocida: ${t.slice(0, 80)}`); continue; }
      m = RE_DOC.exec(t);
      if (m && curso) {
        curso.docente = limpiarDocente(m[1]);
        curso.calificable = m[2].toUpperCase().startsWith("S");
        continue;
      }
      if (RE_ENCABEZADO.test(t)) { colsPag = { _esperando: true }; continue; }
      if (colsPag && colsPag._esperando) {
        const c = parseColumnas(linea);
        if (c) {
          if (c._incompleto) {
            // curso con esquema distinto (p. ej. "Asignaturas Prácticas"): sin AI/EI/AII/EF
            if (curso) curso.esquema_distinto = true;
            if ("NF" in c) cols = { NF: c.NF };
          } else cols = c;
          colsPag = null;
          continue;
        }
        colsPag = null;
      }
      const fila = parseFila(linea);
      if (!fila) continue;
      if (!curso) { avisos.push(`Pág. ${npag}: fila sin curso previo (${fila.estudiante}); omitida.`); continue; }
      const ctx = `Pág. ${npag}, NRC ${curso.nrc}, ${fila.estudiante}`;
      let vals = {};
      const estandar = curso.calificable && !curso.esquema_distinto;
      if (estandar) {
        if (!cols) { avisos.push(`${ctx}: sin encabezado de columnas; fila omitida.`); continue; }
        vals = asignar(fila.nums, cols, avisos, ctx);
      } else if (fila.nums.length) vals.NF = Number(fila.nums[fila.nums.length - 1].text);
      const c100 = Object.fromEntries(COMP.map((k) => [k, vals[k + "100"] ?? null]));
      const pond = { AI: vals.AI25 ?? null, EI: vals.EI20 ?? null, AII: vals.AII25 ?? null, EF: vals.EF30 ?? null };
      const comp = completarComponentes(c100, pond);
      const { esquema_distinto, ...meta } = curso;
      meta.calificable = estandar;
      filas.push({
        periodo, programa: fila.programa, ...meta,
        cedula: fila.cedula, estudiante: fila.estudiante, codigo: fila.codigo,
        ...comp, nota_reportada: vals.NF ?? null, estado: fila.estado,
      });
    }
  });

  const registros = finalizar(filas);
  const info = { paginas: paginas.length, ...infoFilas(registros), filas_texto_plano: totalTexto };
  if (validar) {
    const mios = new Map();
    for (const r of registros) mios.set(`${r.nrc}|${r.grupo}`, (mios.get(`${r.nrc}|${r.grupo}`) ?? 0) + 1);
    if (totalTexto !== registros.length) avisos.push(`Verificación: el parseo por texto plano encontró ${totalTexto} filas y el lector ${registros.length}.`);
    for (const k of new Set([...mios.keys(), ...conteoTexto.keys()])) {
      if ((mios.get(k) ?? 0) !== (conteoTexto.get(k) ?? 0)) {
        const [nrc, grupo] = k.split("|");
        avisos.push(`Verificación: curso NRC ${nrc} grupo ${grupo}: lector=${mios.get(k) ?? 0}, texto plano=${conteoTexto.get(k) ?? 0}.`);
      }
    }
  }
  if (!registros.length) avisos.push("No se encontraron filas de estudiantes en el PDF.");
  if (!periodo) avisos.push("No se encontró el periodo en el PDF.");
  return { registros, avisos, info };
}

// ---------------------------------------------------------------------------
// Carga de pdf.js (navegador) y extracción de items
// ---------------------------------------------------------------------------

let libPdfjs = null;
export function cargarPdfjs() {
  libPdfjs ??= import(/* @vite-ignore */ PDFJS_URL).then((m) => {
    m.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
    return m;
  });
  return libPdfjs;
}

// lib: módulo pdfjs (en el navegador se carga desde cdnjs; en Node, pdfjs-dist de la misma versión).
export async function extraerPaginas(lib, buffer) {
  const doc = await lib.getDocument({ data: new Uint8Array(buffer) }).promise;
  const paginas = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const alto = page.getViewport({ scale: 1 }).height;
    const tc = await page.getTextContent();
    paginas.push({
      alto,
      items: tc.items.filter((i) => "str" in i).map((i) => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width })),
    });
  }
  return paginas;
}

export async function leerPdf(buffer, lib) {
  const l = lib ?? (await cargarPdfjs());
  return parsearPaginas(await extraerPaginas(l, buffer));
}
