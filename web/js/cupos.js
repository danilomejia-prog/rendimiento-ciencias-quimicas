// Proyección de oferta de cupos para el próximo ciclo.
//
// Para cada materia X de la carrera, la demanda del próximo ciclo es:
//   repitentes  = estudiantes matriculados hoy en X que se espera que la pierdan
//                 (Bernoulli con prob. 1 - P(aprobar X)), por la tasa de reinscripción;
//   promovidos  = estudiantes matriculados hoy en algún prerrequisito de X y no en X,
//                 con prob. de aprobar TODOS los prerrequisitos que cursan ahora
//                 (producto de sus P(aprobar)), por la tasa de continuidad;
//   nuevos      = cupos que el usuario fija a mano (p.ej. promovidos de nivelación a primer nivel).
// La suma de Bernoulli independientes es una Poisson-binomial: de ahí la demanda
// esperada y su intervalo del 90 %. Los paralelos salen de dividir la demanda
// (el extremo alto del intervalo, para no quedarse corto) para la capacidad.
//
// Supuestos explícitos (se muestran en la interfaz):
// - Todas las materias se ofertan cada ciclo (lo que se observa en los datos).
// - Quien cursa un prerrequisito ya aprobó los demás prerrequisitos que no cursa ahora,
//   salvo que, con la malla cargada, ese prerrequisito sea de un nivel más alto que la materia
//   más avanzada que cursa hoy: entonces aún no puede tomar la materia.
// - Los grupos "S" son prácticas de los mismos estudiantes del grupo teórico "G":
//   no suman demanda, solo indican cuántos paralelos de práctica tiene la materia.
// - Sin prerrequisitos definidos, una materia solo recibe repitentes y nuevos:
//   la demanda queda subestimada y se marca. Con la malla cargada, una materia de nivel N
//   sin prerrequisitos recibe a quienes cursan materias del nivel N-1 (origen "nivel").
// - Materias sin calificación con pesos (prácticas, titulación) entran si están en la malla:
//   sus estudiantes se dan por aprobados (no hay notas para proyectar) y no generan repitentes.

import { poissonBinomial } from "./proyeccion.js";

const esNum = (v) => typeof v === "number" && Number.isFinite(v);
const r1 = (x) => Math.round(x * 10) / 10;

export function opcionesCuposPorDefecto() {
  return {
    tasa_repitentes: 1, // fracción de quienes pierden que se vuelve a matricular
    tasa_promovidos: 1, // fracción de quienes aprueban el prerrequisito que sigue
    nuevos: {}, // { curso_id: n }
    capacidad: {}, // { curso_id: { teoria, practica } } por materia
    capacidad_teoria: null, // null = la sección teórica más grande observada en la carrera
    capacidad_practica: null, // null = la sección de práctica más grande observada
    primer_nivel: [], // curso_id de primer nivel: reciben la admisión
    admision: 0, // promovidos de nivelación que entran a primer nivel
    niveles: {}, // { curso_id: nivel } de la malla
    nivel_confianza: 0.9,
  };
}

function cuantil(dist, q) {
  let acc = 0;
  for (let i = 0; i < dist.length; i++) {
    acc += dist[i];
    if (acc >= q - 1e-12) return i;
  }
  return dist.length - 1;
}

const sinTildes = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();
const esPractica = (grupo) => /^S/i.test(String(grupo ?? ""));

// Catálogo de materias de un periodo (todas las filas, calificables o no):
// nombre, estudiantes únicos, tamaños de paralelos teóricos (G...) y de práctica (S...).
export function catalogoMaterias(registros) {
  const m = new Map();
  for (const f of registros) {
    const id = f.curso_id || sinTildes(f.curso);
    if (!m.has(id)) m.set(id, { curso_id: id, curso: f.curso, calificable: false, estudiantes: new Set(), teoria: new Map(), practica: new Map() });
    const c = m.get(id);
    c.calificable ||= f.calificable !== false;
    c.estudiantes.add(String(f.cedula));
    const sec = esPractica(f.grupo) ? c.practica : c.teoria;
    const k = `${f.nrc}|${f.grupo}`;
    sec.set(k, (sec.get(k) ?? 0) + 1);
  }
  return m;
}

// Sugerencias de prerrequisito por nombre: "X I" -> "X II", "X II" -> "X III", "FASE I" -> "FASE II".
// Solo entre materias conocidas; el usuario las confirma o corrige.
export function sugerirMalla(materias) {
  const lista = [...materias].map((c) => ({ id: c.curso_id, n: sinTildes(c.curso) }));
  const porNombre = new Map(lista.map((c) => [c.n, c.id]));
  const sig = { I: "II", II: "III", III: "IV", IV: "V" };
  const out = [];
  for (const c of lista) {
    const mt = c.n.match(/^(.*\S)\s+(I|II|III|IV)$/);
    if (!mt) continue;
    const destino = porNombre.get(`${mt[1]} ${sig[mt[2]]}`);
    if (destino) out.push({ de: c.id, a: destino, origen: "sugerido" });
  }
  return out;
}

// malla: [{ de: curso_id prerrequisito, a: curso_id siguiente }]
// proy: filas proyectadas (proyectar) del periodo actual y la carrera.
// registros: todas las filas del periodo y la carrera (incluye grupos S y no calificables).
// materiasExtra: [{ curso_id, curso }] destinos de la malla que no se dictan este ciclo.
export function proyectarCupos(proy, registros, malla = [], opciones = opcionesCuposPorDefecto(), materiasExtra = []) {
  return proyectarCuposDetalle(proy, registros, malla, opciones, materiasExtra).filas;
}

// Igual que proyectarCupos, y además cuántos estudiantes DISTINTOS tendría la carrera el próximo ciclo.
// La suma de cupos por asignatura cuenta a cada estudiante una vez por materia (4 o 5 veces);
// aquí cada estudiante actual cuenta una vez, con P(vuelve) = 1 - prod(1 - q) sobre todas sus
// posibilidades de matrícula (repetir o seguir en cada materia). Quien aprueba todo y no tiene
// materia siguiente en la malla (egresa) no cuenta. Los promovidos de nivelación se suman una vez.
export function proyectarCuposDetalle(proy, registros, malla = [], opciones = opcionesCuposPorDefecto(), materiasExtra = []) {
  const op = { ...opcionesCuposPorDefecto(), ...opciones };
  const cat = catalogoMaterias(registros);
  for (const e of materiasExtra) {
    if (!cat.has(e.curso_id)) cat.set(e.curso_id, { curso_id: e.curso_id, curso: e.curso, calificable: true, estudiantes: new Set(), teoria: new Map(), practica: new Map() });
  }

  // P(aprobar) por estudiante y materia (una fila calificable por par; si hay dos, la peor).
  const conNota = proy.filter((f) => f.categoria !== "Sin notas" && esNum(f.prob_aprobar));
  const probMedia = conNota.length ? conNota.reduce((s, f) => s + f.prob_aprobar, 0) / conNota.length : 0.7;
  const prob = new Map(); // cedula -> Map(curso_id -> p)
  for (const f of proy) {
    const id = f.curso_id || sinTildes(f.curso);
    const p = f.categoria === "Sin notas" || !esNum(f.prob_aprobar) ? probMedia : f.prob_aprobar;
    const ced = String(f.cedula);
    if (!prob.has(ced)) prob.set(ced, new Map());
    const m = prob.get(ced);
    m.set(id, m.has(id) ? Math.min(m.get(id), p) : p);
  }
  // Materias de la malla sin calificación con pesos: sus estudiantes se dan por aprobados.
  const niveles = op.niveles ?? {};
  for (const f of registros) {
    const id = f.curso_id || sinTildes(f.curso);
    if (f.calificable !== false || niveles[id] === undefined || cat.get(id)?.calificable) continue;
    const ced = String(f.cedula);
    if (!prob.has(ced)) prob.set(ced, new Map());
    if (!prob.get(ced).has(id)) prob.get(ced).set(id, 1);
  }

  // Nivel más avanzado que cursa hoy cada estudiante (solo con la malla cargada).
  const nivelEst = new Map();
  for (const [ced, m] of prob) {
    const ns = [...m.keys()].map((k) => niveles[k]).filter((n) => n !== undefined);
    if (ns.length) nivelEst.set(ced, Math.max(...ns));
  }

  const prereqDe = new Map();
  const origenDe = new Map(); // curso_id -> "malla" | "nivel"
  for (const { de, a, origen } of malla) {
    if (!de || !a || de === a) continue;
    if (!prereqDe.has(a)) prereqDe.set(a, new Set());
    prereqDe.get(a).add(de);
    if (origenDe.get(a) !== "malla") origenDe.set(a, origen === "nivel" ? "nivel" : "malla");
  }

  // Capacidad por defecto: la sección más grande que la carrera ya dicta (no la matrícula de cada materia).
  const maxSeccion = (tipo) => Math.max(0, ...[...cat.values()].flatMap((c) => [...c[tipo].values()]));
  const capTeoriaDef = Number(op.capacidad_teoria) || maxSeccion("teoria") || null;
  const capPracticaDef = Number(op.capacidad_practica) || maxSeccion("practica") || null;
  const primerNivel = new Set(op.primer_nivel ?? []);
  const filas = [];
  const noVuelve = new Map(); // cedula -> prod(1 - q)
  const anotar = (ced, q) => noVuelve.set(ced, (noVuelve.get(ced) ?? 1) * (1 - q));
  for (const c of cat.values()) {
    const id = c.curso_id;
    const enMalla = niveles[id] !== undefined;
    if (!c.calificable && !enMalla) continue;
    const pre = [...(prereqDe.get(id) ?? [])];
    const bern = []; // probabilidades individuales de matricularse en X el próximo ciclo
    let rep = 0;
    let pro = 0;

    for (const [ced, m] of prob) {
      const nivelHoy = nivelEst.get(ced);
      if (m.has(id)) {
        const q = (1 - m.get(id)) * op.tasa_repitentes;
        if (q > 0) { bern.push(q); rep += q; anotar(ced, q); }
        continue; // quien cursa X hoy no entra como promovido
      }
      const cursa = pre.filter((k) => m.has(k));
      if (!cursa.length) continue;
      if (nivelHoy !== undefined && pre.some((k) => !m.has(k) && niveles[k] !== undefined && niveles[k] > nivelHoy)) continue;
      const q = cursa.reduce((s, k) => s * m.get(k), 1) * op.tasa_promovidos;
      if (q > 0) { bern.push(q); pro += q; anotar(ced, q); }
    }

    const nuevosManual = op.nuevos[id];
    const nuevosBase = nuevosManual !== undefined && nuevosManual !== "" ? Number(nuevosManual) : primerNivel.has(id) ? Number(op.admision) : 0;
    const nuevos = Math.max(0, Math.round(nuevosBase || 0));
    const dist = poissonBinomial(bern);
    const conf = op.nivel_confianza;
    const lo = cuantil(dist, (1 - conf) / 2) + nuevos;
    const hi = cuantil(dist, 1 - (1 - conf) / 2) + nuevos;
    const esperada = rep + pro + nuevos;

    const capT = Number(op.capacidad[id]?.teoria) || capTeoriaDef;
    const tienePractica = c.practica.size > 0;
    const capP = tienePractica ? Number(op.capacidad[id]?.practica) || capPracticaDef : null;
    const paralelos = (n, cap) => (cap ? Math.max(n > 0 ? 1 : 0, Math.ceil(n / cap)) : null);

    filas.push({
      curso_id: id,
      curso: c.curso,
      nivel: enMalla ? niveles[id] : null,
      sin_calificacion: !c.calificable,
      matriculados_actuales: c.estudiantes.size,
      prerrequisitos: pre.map((k) => ({ curso_id: k, curso: cat.get(k)?.curso ?? k })),
      origen_promovidos: pre.length ? origenDe.get(id) : null,
      sin_prerrequisito: pre.length === 0 && !primerNivel.has(id),
      primer_nivel: primerNivel.has(id),
      repitentes_esperados: r1(rep),
      promovidos_esperados: r1(pro),
      nuevos,
      demanda_esperada: r1(esperada),
      demanda_min: lo,
      demanda_max: hi,
      variacion: r1(esperada - c.estudiantes.size),
      capacidad_teoria: capT,
      capacidad_practica: capP,
      paralelos_teoria_actuales: c.teoria.size,
      paralelos_practica_actuales: c.practica.size,
      paralelos_teoria: paralelos(hi, capT),
      paralelos_practica: tienePractica ? paralelos(hi, capP) : null,
      distribucion: dist.map((v, i) => [i + nuevos, v]).filter(([, v]) => v > 1e-4),
    });
  }
  filas.sort((a, b) => b.demanda_esperada - a.demanda_esperada);

  const pVuelve = [...prob.keys()].map((ced) => 1 - (noVuelve.get(ced) ?? 1));
  const continuan = pVuelve.reduce((a, v) => a + v, 0);
  const distE = poissonBinomial(pVuelve);
  const nivelacion = primerNivel.size ? Math.max(0, Math.round(Number(op.admision) || 0)) : 0;
  const cupos = filas.reduce((a, f) => a + f.demanda_esperada, 0);
  const total = continuan + nivelacion;
  const estudiantes = {
    actuales: prob.size,
    actuales_con_notas: new Set(proy.map((f) => String(f.cedula))).size,
    continuan: r1(continuan),
    egresan_o_salen: r1(prob.size - continuan),
    nivelacion,
    esperados: r1(total),
    min: cuantil(distE, (1 - op.nivel_confianza) / 2) + nivelacion,
    max: cuantil(distE, 1 - (1 - op.nivel_confianza) / 2) + nivelacion,
    materias_por_estudiante: total > 0 ? Math.round((cupos / total) * 100) / 100 : null,
  };
  return { filas, estudiantes };
}

// Subtotales por nivel de la malla (null = materias que no están en la malla), en orden de nivel.
export function resumenPorNivel(filas) {
  const g = new Map();
  for (const f of filas) {
    const k = f.nivel ?? null;
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(f);
  }
  return [...g.entries()]
    .sort(([a], [b]) => (a === null) - (b === null) || a - b)
    .map(([nivel, fs]) => ({
      nivel,
      ...resumenCupos(fs),
      filas: [...fs].sort((a, b) => String(a.curso).localeCompare(String(b.curso), "es")),
    }));
}

export function resumenCupos(filas) {
  const s = (k) => r1(filas.reduce((a, f) => a + (f[k] ?? 0), 0));
  return {
    materias: filas.length,
    sin_prerrequisito: filas.filter((f) => f.sin_prerrequisito).length,
    demanda_esperada: s("demanda_esperada"),
    repitentes_esperados: s("repitentes_esperados"),
    promovidos_esperados: s("promovidos_esperados"),
    nuevos: s("nuevos"),
    matriculados_actuales: s("matriculados_actuales"),
    paralelos_teoria: filas.reduce((a, f) => a + (f.paralelos_teoria ?? 0), 0),
    paralelos_teoria_actuales: filas.reduce((a, f) => a + f.paralelos_teoria_actuales, 0),
    paralelos_practica: filas.reduce((a, f) => a + (f.paralelos_practica ?? 0), 0),
    paralelos_practica_actuales: filas.reduce((a, f) => a + f.paralelos_practica_actuales, 0),
  };
}
