// Configuración de Cupos (una por carrera) y el cálculo que comparten las vistas.
// Sin DOM: se puede probar con node.

import { catalogoMaterias, opcionesCuposPorDefecto, proyectarCuposDetalle, resumenCupos, resumenPorNivel } from "./cupos.js";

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
    admision: 0, // promovidos de nivelación a primer nivel
    niveles: {}, // { curso_id: nivel } desde la malla en PDF
    malla_info: null, // { programa, malla, materias, pares, externos, cargada } del último PDF de malla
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
  for (const [id, v] of Object.entries(g.niveles && typeof g.niveles === "object" ? g.niveles : {})) {
    const x = num(v, 1, 30);
    if (id && x !== null) c.niveles[id] = Math.round(x);
  }
  if (g.malla_info && typeof g.malla_info === "object") {
    const mi = g.malla_info;
    c.malla_info = {
      programa: String(mi.programa ?? ""),
      malla: String(mi.malla ?? ""),
      materias: num(mi.materias, 0) ?? 0,
      pares: num(mi.pares, 0) ?? 0,
      externos: Array.isArray(mi.externos) ? mi.externos.map(String) : [],
      cargada: String(mi.cargada ?? ""),
    };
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

// Aplica una malla leída del PDF de NOVA (lectores/malla.js): reemplaza los prerrequisitos,
// fija el nivel de cada materia, marca el primer nivel y guarda los nombres de las materias
// que aún no aparecen en las notas. Conserva admisión, capacidades, tasas y cupos manuales.
export function aplicarMallaPdf(cfg, res, cargada = new Date().toISOString().slice(0, 10)) {
  const c = normalizarCfg(cfg);
  c.malla = res.pares.map(({ de, a }) => ({ de, a }));
  c.niveles = Object.fromEntries(res.materias.filter((m) => m.nivel !== null).map((m) => [m.curso_id, m.nivel]));
  c.primer_nivel = res.materias.filter((m) => m.nivel === 1).map((m) => m.curso_id);
  for (const m of res.materias) {
    if (m.curso && !c.extras.some((x) => x.curso_id === m.curso_id)) c.extras.push({ curso_id: m.curso_id, curso: m.curso });
  }
  c.malla_info = { programa: res.programa, malla: res.malla, materias: res.materias.length, pares: res.pares.length, externos: res.externos, cargada };
  return normalizarCfg(c);
}

// Prerrequisitos efectivos: los de la malla más, para cada materia de nivel N > 1 sin
// prerrequisitos, las materias del nivel N-1 (origen "nivel": quienes cursan ese nivel la siguen).
export function mallaEfectiva(cfg) {
  const out = cfg.malla.map((p) => ({ ...p, origen: "malla" }));
  const conPre = new Set(cfg.malla.map((p) => p.a));
  const porNivel = new Map();
  for (const [id, n] of Object.entries(cfg.niveles)) {
    if (!porNivel.has(n)) porNivel.set(n, []);
    porNivel.get(n).push(id);
  }
  for (const [id, n] of Object.entries(cfg.niveles)) {
    if (n <= 1 || conPre.has(id)) continue;
    for (const de of porNivel.get(n - 1) ?? []) out.push({ de, a: id, origen: "nivel" });
  }
  return out;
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
  const necesarias = new Set([...cfg.malla.map((p) => p.a), ...cfg.primer_nivel, ...Object.keys(cfg.niveles)]);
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
    niveles: cfg.niveles,
  };
  const { filas, estudiantes } = proyectarCuposDetalle(proy, registros, mallaEfectiva(cfg), opciones, extra);
  // Prerrequisitos por nombre aunque no se dicten este ciclo.
  for (const f of filas) f.prerrequisitos = f.prerrequisitos.map((p) => ({ curso_id: p.curso_id, curso: nombre.get(p.curso_id) ?? p.curso }));
  return { filas, estudiantes, conMalla: cfg.malla.length > 0, resumen: resumenCupos(filas), porNivel: resumenPorNivel(filas), materias, observada: capacidadObservada(registros), nombre };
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
