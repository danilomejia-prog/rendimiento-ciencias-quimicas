// Configuración de Cupos (una por carrera) y el cálculo que comparten las vistas.
// Sin DOM: se puede probar con node.

import { catalogoMaterias, opcionesCuposPorDefecto, proyectarCupos, resumenCupos } from "./cupos.js";

const sinTildes = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
const num = (v, min = 0, max = Infinity) => {
  if (v === null || v === undefined || v === "") return null;
  const x = Number(String(v).replace(",", "."));
  return Number.isFinite(x) && x >= min && x <= max ? x : null;
};

export function cfgPorDefecto() {
  return {
    malla: [], // [{ de, a }] prerrequisito -> materia siguiente
    extras: [], // [{ curso_id, curso }] materias que aún no existen en los datos
    primer_nivel: [], // curso_id
    admision: 0,
    nuevos: {}, // { curso_id: n } sobrescribe la admisión
    capacidad: {}, // { curso_id: { teoria, practica } }
    capacidad_teoria: null, // null = observada
    capacidad_practica: null,
    tasa_repitentes: 1, // fracción 0..1
    tasa_promovidos: 1,
  };
}

// Acepta cualquier cosa guardada o importada y devuelve una configuración válida.
export function normalizarCfg(g) {
  const c = cfgPorDefecto();
  if (!g || typeof g !== "object") return c;
  const visto = new Set();
  for (const p of Array.isArray(g.malla) ? g.malla : []) {
    const de = String(p?.de ?? "").trim();
    const a = String(p?.a ?? "").trim();
    if (!de || !a || de === a || visto.has(`${de}>${a}`)) continue;
    visto.add(`${de}>${a}`);
    c.malla.push({ de, a });
  }
  for (const e of Array.isArray(g.extras) ? g.extras : []) {
    const id = String(e?.curso_id ?? "").trim();
    const nombre = String(e?.curso ?? "").trim();
    if (id && nombre && !c.extras.some((x) => x.curso_id === id)) c.extras.push({ curso_id: id, curso: nombre });
  }
  c.primer_nivel = [...new Set((Array.isArray(g.primer_nivel) ? g.primer_nivel : []).map(String).filter(Boolean))];
  c.admision = num(g.admision, 0) ?? 0;
  for (const [id, v] of Object.entries(g.nuevos && typeof g.nuevos === "object" ? g.nuevos : {})) {
    const x = num(v, 0);
    if (x !== null) c.nuevos[id] = Math.round(x);
  }
  for (const [id, v] of Object.entries(g.capacidad && typeof g.capacidad === "object" ? g.capacidad : {})) {
    const teoria = num(v?.teoria, 1);
    const practica = num(v?.practica, 1);
    if (teoria !== null || practica !== null) c.capacidad[id] = { teoria, practica };
  }
  c.capacidad_teoria = num(g.capacidad_teoria, 1);
  c.capacidad_practica = num(g.capacidad_practica, 1);
  c.tasa_repitentes = num(g.tasa_repitentes, 0, 1) ?? 1;
  c.tasa_promovidos = num(g.tasa_promovidos, 0, 1) ?? 1;
  return c;
}

// Materias que se pueden elegir: las calificables de todos los periodos de la carrera más las creadas a mano.
export function materiasDisponibles(registrosTodos, cfg) {
  const cat = catalogoMaterias(registrosTodos);
  const lista = [...cat.values()].filter((c) => c.calificable).map((c) => ({ curso_id: c.curso_id, curso: c.curso }));
  for (const e of cfg.extras) if (!lista.some((m) => m.curso_id === e.curso_id)) lista.push({ curso_id: e.curso_id, curso: e.curso });
  return lista.sort((a, b) => a.curso.localeCompare(b.curso, "es"));
}

// Capacidad observada: la sección de teoría y de práctica más grande que hoy dicta la carrera.
export function capacidadObservada(registros) {
  const cat = catalogoMaterias(registros);
  const mayor = (tipo) => Math.max(0, ...[...cat.values()].flatMap((c) => [...c[tipo].values()]));
  return { teoria: mayor("teoria") || null, practica: mayor("practica") || null };
}

// Calcula las filas de cupos con la configuración. `registrosTodos` son las filas de todos los
// periodos de la carrera (solo para nombrar materias); `registros` y `proy`, las del periodo base.
export function calcularCupos({ proy, registros, registrosTodos = registros, cfg }) {
  const materias = materiasDisponibles(registrosTodos, cfg);
  const hoy = catalogoMaterias(registros);
  const nombre = new Map(materias.map((m) => [m.curso_id, m.curso]));
  const necesarias = new Set([...cfg.malla.map((p) => p.a), ...cfg.primer_nivel]);
  const extra = [...necesarias].filter((id) => !hoy.has(id)).map((id) => ({ curso_id: id, curso: nombre.get(id) ?? id }));
  const opciones = {
    ...opcionesCuposPorDefecto(),
    tasa_repitentes: cfg.tasa_repitentes,
    tasa_promovidos: cfg.tasa_promovidos,
    nuevos: cfg.nuevos,
    capacidad: cfg.capacidad,
    capacidad_teoria: cfg.capacidad_teoria,
    capacidad_practica: cfg.capacidad_practica,
    primer_nivel: cfg.primer_nivel,
    admision: cfg.admision,
  };
  const filas = proyectarCupos(proy, registros, cfg.malla, opciones, extra);
  // Prerrequisitos por nombre aunque no se dicten este ciclo.
  for (const f of filas) f.prerrequisitos = f.prerrequisitos.map((p) => ({ curso_id: p.curso_id, curso: nombre.get(p.curso_id) ?? p.curso }));
  return { filas, resumen: resumenCupos(filas), materias, observada: capacidadObservada(registros), nombre };
}

// ---------------------------------------------------------------- malla en CSV

function partir(linea, sep) {
  const out = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < linea.length; i++) {
    const ch = linea[i];
    if (q) {
      if (ch === '"' && linea[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

const csvCel = (v) => (/[;"\r\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

export function crearMallaCsv(malla) {
  return "﻿" + ["prerrequisito;siguiente", ...malla.map((p) => `${csvCel(p.de)};${csvCel(p.a)}`)].join("\r\n") + "\r\n";
}

// Lee "prerrequisito;siguiente" por curso_id o por nombre. Devuelve los pares válidos y qué líneas no se pudieron leer.
export function leerMallaCsv(texto, materias) {
  const porId = new Map(materias.map((m) => [sinTildes(m.curso_id), m.curso_id]));
  const porNombre = new Map(materias.map((m) => [sinTildes(m.curso), m.curso_id]));
  const resolver = (t) => porId.get(sinTildes(t)) ?? porNombre.get(sinTildes(t)) ?? null;
  const lineas = String(texto ?? "").replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  const sep = lineas.some((l) => l.includes(";")) ? ";" : lineas.some((l) => l.includes("\t")) ? "\t" : ",";
  const pares = [];
  const errores = [];
  let repetidos = 0;
  lineas.forEach((l, i) => {
    const [x = "", y = ""] = partir(l, sep);
    const de = resolver(x);
    const a = resolver(y);
    if (i === 0 && (!de || !a) && /^PRE-?R?REQ/.test(sinTildes(x))) return; // encabezado
    if (!de || !a) { errores.push(`Línea ${i + 1}: no se reconoce ${!de ? `"${x}"` : `"${y}"`}.`); return; }
    if (de === a) { errores.push(`Línea ${i + 1}: una materia no puede ser prerrequisito de sí misma.`); return; }
    if (pares.some((p) => p.de === de && p.a === a)) { repetidos++; return; }
    pares.push({ de, a });
  });
  return { pares, errores, repetidos };
}
