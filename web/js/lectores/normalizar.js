// Esquema normalizado y utilidades comunes de los lectores (port de lectores/base.py).

export const COMP = ["AI", "EI", "AII", "EF"];
export const PESOS = { AI: 25, EI: 20, AII: 25, EF: 30 };
export const COLUMNAS = [
  "periodo", "programa", "curso_id", "curso", "nrc", "grupo", "calificable", "docente",
  "cedula", "estudiante", "codigo", "AI", "EI", "AII", "EF", "nota_reportada", "estado", "carrera",
];
const CAMPOS_TEXTO = ["periodo", "programa", "curso_id", "curso", "nrc", "grupo", "docente", "cedula", "estudiante", "codigo", "estado", "carrera"];

const esFinito = (v) => typeof v === "number" && Number.isFinite(v);

// '73,00', '73.00', ' ' o null -> número (null si no hay número)
export function aNumero(valor) {
  if (valor === null || valor === undefined) return null;
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : null;
  let s = String(valor).trim().replace(/\s+/g, "");
  if (["", "-", "--", "nan", "NaN", "None"].includes(s)) return null;
  if (s.includes(",") && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(",", ".");
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : null;
}

// 'APELLIDO NOMBRE - C000123' -> ['APELLIDO NOMBRE', 'C000123']
export function separarEstudiante(texto) {
  const t = String(texto ?? "").replace(/\s+/g, " ").trim();
  const m = /^(.*?)\s*-\s*(C\d+)\s*$/.exec(t);
  return m ? [m[1].trim(), m[2]] : [t, ""];
}

// '0702774936 - NOMBRE - C00109473' -> 'NOMBRE'
export function limpiarDocente(texto) {
  let t = String(texto ?? "").replace(/\s+/g, " ").trim();
  t = t.replace(/^\d{6,13}\s*-\s*/, "");
  t = t.replace(/\s*-\s*C\d+\s*$/, "");
  return t.trim();
}

// Para cada componente usa /100; si falta pero existe la ponderada, la deriva.
export function completarComponentes(c100, ponderada) {
  const out = {};
  for (const k of COMP) {
    let v = c100[k];
    if (!esFinito(v) && esFinito(ponderada[k])) v = (ponderada[k] / PESOS[k]) * 100;
    out[k] = esFinito(v) ? v : null;
  }
  return out;
}

// Asegura columnas, tipos y orden del esquema normalizado.
export function finalizar(filas) {
  return filas.map((f) => {
    const o = {};
    for (const c of COLUMNAS) {
      if (CAMPOS_TEXTO.includes(c)) o[c] = String(f[c] ?? "").trim();
      else if (c === "calificable") o[c] = f[c] === undefined || f[c] === null ? true : Boolean(f[c]);
      else o[c] = esFinito(f[c]) ? f[c] : null;
    }
    return o;
  });
}

export const claveRegistro = (r) => `${r.periodo}|${r.nrc}|${r.cedula}`;

// Conserva la última fila de cada (periodo, nrc, cédula).
export function deduplicar(filas) {
  const m = new Map();
  for (const f of filas) m.set(claveRegistro(f), f);
  return [...m.values()];
}

// Conteos por curso para la vista previa.
export function resumenCursosLectura(filas) {
  const m = new Map();
  for (const f of filas) {
    const k = `${f.periodo}|${f.nrc}`;
    if (!m.has(k)) m.set(k, { periodo: f.periodo, nrc: f.nrc, curso: f.curso, grupo: f.grupo, docente: f.docente, calificable: f.calificable, estudiantes: 0, AI: 0, EI: 0, AII: 0, EF: 0 });
    const c = m.get(k);
    c.estudiantes++;
    for (const k2 of COMP) if (esFinito(f[k2])) c[k2]++;
  }
  return [...m.values()];
}

export function infoFilas(filas) {
  const cursos = new Set(filas.map((f) => `${f.periodo}|${f.nrc}`));
  const calif = new Set(filas.filter((f) => f.calificable).map((f) => `${f.periodo}|${f.nrc}`));
  return { filas: filas.length, cursos: cursos.size, calificables: calif.size };
}
