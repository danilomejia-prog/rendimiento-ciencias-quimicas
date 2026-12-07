// Lógica de proyección de notas y riesgo académico.
// Port fiel de logica/proyeccion.py (misma matemática, mismos nombres de campo).
//
// Registro normalizado (una fila por estudiante-curso):
//   { periodo, programa, curso_id, curso, nrc, grupo, calificable, docente,
//     cedula, estudiante, codigo, AI, EI, AII, EF, nota_reportada, estado }
// AI/EI/AII/EF: nota sobre 100 o null si no hay nota.
//
// Modelo:
// 1. Por curso (periodo+nrc), un componente está "registrado" si lo tiene al
//    menos la mitad de los estudiantes. El resto está pendiente.
// 2. Acumulado = puntos de los componentes registrados (vacío = 0, se marca).
// 3. Cada pendiente se estima con regresión a la media, por tipo
//    (aprovechamiento con aprovechamiento, examen con examen):
//       mu = media_curso + k * (rendimiento_estudiante - media_curso)
// 4. Incertidumbre: sigma residual por componente, correlación rho entre
//    pendientes; P(aprobar) = P(Normal truncada a [acum, acum+restante] >= umbral).
// 5. Aprobados por curso: Poisson-binomial exacta (intervalo 90 %).

export const COMPONENTES = [
  { key: "AI", nombre: "Aprovechamiento I", peso: 25, tipo: "aprov" },
  { key: "EI", nombre: "Examen Interciclo", peso: 20, tipo: "examen" },
  { key: "AII", nombre: "Aprovechamiento II", peso: 25, tipo: "aprov" },
  { key: "EF", nombre: "Examen Final", peso: 30, tipo: "examen" },
];
export const COMP_KEYS = COMPONENTES.map((c) => c.key);
export const PESO = Object.fromEntries(COMPONENTES.map((c) => [c.key, c.peso]));
export const TIPO = Object.fromEntries(COMPONENTES.map((c) => [c.key, c.tipo]));
export const NOMBRE = Object.fromEntries(COMPONENTES.map((c) => [c.key, c.nombre]));

// De peor a mejor. "Sin notas" va aparte.
export const CATEGORIAS = [
  "Sin posibilidad",
  "Crítico",
  "Riesgo alto",
  "Riesgo moderado",
  "Bajo riesgo",
  "Aprobado asegurado",
  "Sin notas",
];
export const EN_PELIGRO = new Set(["Sin posibilidad", "Crítico", "Riesgo alto"]);

export function parametrosPorDefecto() {
  return {
    umbral: 60, // nota mínima para aprobar (/100), confirmada por el usuario
    k: { aprov: 0.6, examen: 0.6 },
    sigma_min: 8,
    sigma_max: 25,
    sigma_fija: { aprov: null, examen: null },
    rho: 0.5,
    min_fraccion_registrado: 0.5,
    corte_bajo: 0.8,
    corte_moderado: 0.5,
    corte_alto: 0.2,
    // Regla de la facultad: con 27 puntos o menos de 45 al interciclo
    // (Aprovechamiento I /25 + Examen Interciclo /20, es decir el 60 %),
    // el estudiante está en más riesgo de perder: mínimo "Riesgo alto".
    regla_interciclo: true,
    umbral_interciclo: 27,
    fuente: "valores por defecto",
  };
}

// Puntos al interciclo (/45) si el curso ya registró AI y EI y aún no el examen final.
export function puntosInterciclo(registrados, acumuladoFila) {
  if (!registrados.includes("AI") || !registrados.includes("EI") || registrados.includes("EF")) return null;
  return acumuladoFila;
}

const ORDEN = new Map(CATEGORIAS.map((c, i) => [c, i]));
// Sube la categoría hasta "Riesgo alto" si era mejor (nunca la mejora).
function aplicarReglaInterciclo(cat, alerta) {
  if (!alerta || cat === "Sin notas") return cat;
  return ORDEN.get(cat) > ORDEN.get("Riesgo alto") ? "Riesgo alto" : cat;
}

// ---------------------------------------------------------------------------
// Utilidades numéricas
// ---------------------------------------------------------------------------

const esNum = (v) => typeof v === "number" && Number.isFinite(v);
const clip = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const r = (x, d) => (esNum(x) ? Math.round(x * 10 ** d) / 10 ** d : null);

// erf de Abramowitz-Stegun 7.1.26 (error < 1.5e-7), suficiente para probabilidades.
function erf(x) {
  const s = Math.sign(x);
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return s * y;
}
export const phi = (z) => 0.5 * (1 + erf(z / Math.SQRT2));

const media = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN);
function sd(a) {
  if (a.length < 2) return 15; // misma convención que la versión Python
  const m = media(a);
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1));
}
function mediana(a) {
  const v = a.filter(esNum).sort((x, y) => x - y);
  if (!v.length) return NaN;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
const nota = (row, c) => (esNum(row[c]) ? row[c] : 0);

function mediaPonderada(row, cols) {
  const w = cols.reduce((s, c) => s + PESO[c], 0);
  return cols.reduce((s, c) => s + nota(row, c) * PESO[c], 0) / w;
}

export function componentesRegistrados(filas, frac = 0.5) {
  const n = filas.length;
  if (!n) return [];
  return COMP_KEYS.filter((c) => filas.filter((f) => esNum(f[c])).length / n >= frac);
}

export function poissonBinomial(probs) {
  const dist = new Float64Array(probs.length + 1);
  dist[0] = 1;
  probs.forEach((p, i) => {
    for (let j = i + 1; j >= 1; j--) dist[j] = dist[j] * (1 - p) + dist[j - 1] * p;
    dist[0] *= 1 - p;
  });
  return Array.from(dist);
}

function cuantilDiscreto(dist, q) {
  let acc = 0;
  for (let i = 0; i < dist.length; i++) {
    acc += dist[i];
    if (acc >= q - 1e-12) return i;
  }
  return dist.length - 1;
}

// ---------------------------------------------------------------------------
// Categorización
// ---------------------------------------------------------------------------

export function categorizar(prob, necesita, pesoRestante, tieneNotas, par) {
  if (!tieneNotas) return "Sin notas";
  if (necesita <= 0) return "Aprobado asegurado";
  if (necesita > pesoRestante + 1e-9) return "Sin posibilidad";
  if (prob >= par.corte_bajo) return "Bajo riesgo";
  if (prob >= par.corte_moderado) return "Riesgo moderado";
  if (prob >= par.corte_alto) return "Riesgo alto";
  return "Crítico";
}

// ---------------------------------------------------------------------------
// Proyección por curso
// ---------------------------------------------------------------------------

function statsTipo(filas, registrados) {
  const out = {};
  for (const tipo of ["aprov", "examen"]) {
    const cols = registrados.filter((c) => TIPO[c] === tipo);
    if (cols.length) {
      const rend = filas.map((f) => mediaPonderada(f, cols));
      out[tipo] = { media: media(rend), sd: sd(rend) };
    }
  }
  if (registrados.length) {
    const rend = filas.map((f) => mediaPonderada(f, registrados));
    out.global = { media: media(rend), sd: sd(rend) };
  }
  return out;
}

export function proyectarCurso(filas, par) {
  const registrados = componentesRegistrados(filas, par.min_fraccion_registrado);
  const pendientes = COMP_KEYS.filter((c) => !registrados.includes(c));
  const pesoEval = registrados.reduce((s, c) => s + PESO[c], 0);
  const pesoRest = 100 - pesoEval;
  const stats = statsTipo(filas, registrados);

  return filas.map((f) => {
    const faltantes = registrados.filter((c) => !esNum(f[c]));
    const tieneNotas = registrados.length > 0 && faltantes.length < registrados.length;
    const acum = registrados.reduce((s, c) => s + (nota(f, c) * PESO[c]) / 100, 0);
    const rendActual = pesoEval > 0 ? (acum / pesoEval) * 100 : NaN;
    const necesita = par.umbral - acum;

    const rendTipo = {};
    for (const tipo of ["aprov", "examen"]) {
      const cols = registrados.filter((c) => TIPO[c] === tipo);
      if (cols.length) rendTipo[tipo] = mediaPonderada(f, cols);
    }

    let muPts = 0;
    const sigPts = [];
    const esperado = {};
    for (const c of pendientes) {
      const tipo = TIPO[c];
      const base = tipo in rendTipo && tipo in stats ? tipo : "global";
      let muPct, sdPct;
      if (base === "global" && !("global" in stats)) {
        muPct = 60;
        sdPct = 20; // sin información alguna
      } else {
        const s = base in rendTipo ? rendTipo[base] : rendActual;
        const m = stats[base].media;
        const k = par.k[tipo] ?? 0.6;
        muPct = m + k * (s - m);
        const fija = par.sigma_fija[tipo];
        sdPct = fija ? fija : stats[base].sd * Math.sqrt(Math.max(1 - k * k, 0));
        sdPct = clip(sdPct, par.sigma_min, par.sigma_max);
      }
      muPct = clip(muPct, 0, 100);
      esperado[c] = muPct;
      muPts += (muPct * PESO[c]) / 100;
      sigPts.push((sdPct * PESO[c]) / 100);
    }

    const proy = acum + muPts;
    let sigma = 0;
    if (sigPts.length) {
      const sum = sigPts.reduce((s, v) => s + v, 0);
      const sumSq = sigPts.reduce((s, v) => s + v * v, 0);
      sigma = Math.sqrt(sumSq + par.rho * (sum * sum - sumSq));
    }

    let prob;
    if (necesita <= 0) prob = 1;
    else if (necesita > pesoRest + 1e-9) prob = 0;
    else if (sigma === 0) prob = proy >= par.umbral ? 1 : 0;
    else {
      // Normal truncada al rango alcanzable [acum, acum + restante]
      const a = phi((acum - proy) / sigma);
      const b = phi((acum + pesoRest - proy) / sigma);
      const u = phi((par.umbral - proy) / sigma);
      prob = b - a > 1e-12 ? clip((b - u) / (b - a), 0, 1) : proy >= par.umbral ? 1 : 0;
    }

    const lo = acum;
    const hi = acum + pesoRest;
    // Puntos AI+EI (/45) solo en etapa de interciclo; con AII ya registrado se aísla la parte AI+EI.
    const ptsInter = puntosInterciclo(registrados, (nota(f, "AI") * PESO.AI + nota(f, "EI") * PESO.EI) / 100);
    const alerta = par.regla_interciclo !== false && tieneNotas && ptsInter !== null && ptsInter <= (par.umbral_interciclo ?? 27) + 1e-9;
    return {
      ...f,
      acumulado: r(acum, 2),
      peso_evaluado: pesoEval,
      peso_restante: pesoRest,
      rendimiento_actual: pesoEval > 0 ? r(rendActual, 1) : null,
      necesita_puntos: r(Math.max(necesita, 0), 2),
      necesita_pct_restante: pesoRest > 0 ? r((necesita / pesoRest) * 100, 1) : null,
      proyeccion: r(clip(proy, 0, 100), 2),
      proy_baja: r(clip(proy - sigma, lo, hi), 2),
      proy_alta: r(clip(proy + sigma, lo, hi), 2),
      sigma: r(sigma, 2),
      prob_aprobar: r(prob, 3),
      categoria: aplicarReglaInterciclo(categorizar(prob, necesita, pesoRest, tieneNotas, par), alerta),
      categoria_modelo: categorizar(prob, necesita, pesoRest, tieneNotas, par),
      puntos_interciclo: ptsInter === null ? null : r(ptsInter, 2),
      alerta_interciclo: alerta,
      faltan_notas: faltantes.map((c) => NOMBRE[c]),
      componentes_registrados: registrados,
      componentes_pendientes: pendientes,
      esperado: Object.fromEntries(Object.entries(esperado).map(([c, v]) => [c, r(v, 1)])),
    };
  });
}

function agrupar(filas, claveFn) {
  const m = new Map();
  for (const f of filas) {
    const k = claveFn(f);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(f);
  }
  return m;
}

// Proyecta todos los cursos calificables, agrupados por (periodo, nrc).
export function proyectar(registros, par = parametrosPorDefecto()) {
  const calif = registros.filter((f) => f.calificable !== false);
  const out = [];
  for (const g of agrupar(calif, (f) => `${f.periodo}|${f.nrc}`).values()) out.push(...proyectarCurso(g, par));
  return out;
}

// ---------------------------------------------------------------------------
// Resúmenes
// ---------------------------------------------------------------------------

const conNotas = (proy) => proy.filter((f) => f.categoria !== "Sin notas");

export function resumenCursos(proy) {
  const out = [];
  for (const g0 of agrupar(proy, (f) => `${f.periodo}|${f.nrc}`).values()) {
    const g = conNotas(g0);
    if (!g.length) continue;
    const p = g.map((f) => f.prob_aprobar);
    const dist = poissonBinomial(p);
    const esperados = p.reduce((s, v) => s + v, 0);
    const n = g.length;
    const porCat = Object.fromEntries(CATEGORIAS.slice(0, -1).map((c) => [c, g.filter((f) => f.categoria === c).length]));
    out.push({
      periodo: g[0].periodo,
      nrc: g[0].nrc,
      curso_id: g[0].curso_id,
      curso: g[0].curso,
      grupo: g[0].grupo,
      docente: g[0].docente,
      n,
      componentes_registrados: g[0].componentes_registrados,
      promedio_actual: r(media(g.map((f) => f.rendimiento_actual).filter(esNum)), 1),
      mediana_actual: r(mediana(g.map((f) => f.rendimiento_actual)), 1),
      promedio_proyectado: r(media(g.map((f) => f.proyeccion)), 1),
      aprobados_esperados: r(esperados, 1),
      aprobados_min_90: cuantilDiscreto(dist, 0.05),
      aprobados_max_90: cuantilDiscreto(dist, 0.95),
      reprobados_esperados: r(n - esperados, 1),
      tasa_aprobacion_esperada: r((esperados / n) * 100, 1),
      en_peligro: g.filter((f) => EN_PELIGRO.has(f.categoria)).length,
      alertas_interciclo: g.filter((f) => f.alerta_interciclo).length,
      por_categoria: porCat,
      distribucion: dist,
    });
  }
  return out;
}

export function resumenEstudiantes(proy) {
  const out = [];
  for (const x of agrupar(conNotas(proy), (f) => `${f.periodo}|${f.cedula}`).values()) {
    const peligro = x.filter((f) => EN_PELIGRO.has(f.categoria)).sort((a, b) => a.prob_aprobar - b.prob_aprobar);
    out.push({
      periodo: x[0].periodo,
      cedula: x[0].cedula,
      estudiante: x[0].estudiante,
      codigo: x[0].codigo ?? "",
      materias: x.length,
      materias_en_peligro: peligro.length,
      alertas_interciclo: x.filter((f) => f.alerta_interciclo).length,
      perdidas_esperadas: r(x.reduce((s, f) => s + (1 - f.prob_aprobar), 0), 2),
      prob_aprobar_todo: r(x.reduce((s, f) => s * f.prob_aprobar, 1), 3),
      rendimiento_promedio: r(media(x.map((f) => f.rendimiento_actual).filter(esNum)), 1),
      peor_prob: r(Math.min(...x.map((f) => f.prob_aprobar)), 3),
      materias_peligro: peligro.map((f) => ({ curso: f.curso, nrc: f.nrc, prob: f.prob_aprobar, categoria: f.categoria })),
    });
  }
  return out.sort((a, b) => b.materias_en_peligro - a.materias_en_peligro || b.perdidas_esperadas - a.perdidas_esperadas);
}

export function resumenGlobal(proy) {
  const g = conNotas(proy);
  const p = g.map((f) => f.prob_aprobar);
  const esperados = p.reduce((s, v) => s + v, 0);
  let lo, hi;
  if (p.length <= 6000) {
    const dist = poissonBinomial(p);
    lo = cuantilDiscreto(dist, 0.05);
    hi = cuantilDiscreto(dist, 0.95);
  } else {
    const s = Math.sqrt(p.reduce((a, v) => a + v * (1 - v), 0));
    lo = Math.floor(esperados - 1.645 * s);
    hi = Math.ceil(esperados + 1.645 * s);
  }
  const peligro = g.filter((f) => EN_PELIGRO.has(f.categoria));
  return {
    registros: g.length,
    estudiantes: new Set(g.map((f) => f.cedula)).size,
    cursos: new Set(g.map((f) => `${f.periodo}|${f.nrc}`)).size,
    aprobaciones_esperadas: r(esperados, 1),
    aprobaciones_min_90: lo,
    aprobaciones_max_90: hi,
    reprobaciones_esperadas: r(p.length - esperados, 1),
    tasa_aprobacion_esperada: p.length ? r((esperados / p.length) * 100, 1) : null,
    registros_en_peligro: peligro.length,
    estudiantes_en_peligro: new Set(peligro.map((f) => f.cedula)).size,
    alertas_interciclo: g.filter((f) => f.alerta_interciclo).length,
    estudiantes_alerta_interciclo: new Set(g.filter((f) => f.alerta_interciclo).map((f) => f.cedula)).size,
    por_categoria: Object.fromEntries(CATEGORIAS.slice(0, -1).map((c) => [c, g.filter((f) => f.categoria === c).length])),
  };
}

// Vista por estudiante del periodo: cada estudiante cuenta una vez.
// - categoria: la de su materia más comprometida (la peor).
// - P(aprobar todo) = producto de sus P(aprobar) (materias independientes, como en el resto del modelo);
//   la suma sobre estudiantes es una Poisson-binomial: esperados e intervalo de 90 %.
// - perdidas: número esperado de estudiantes que pierden 0, 1, 2 y 3 o más materias
//   (suma de la Poisson-binomial de cada estudiante sobre sus materias).
// - escenarios: estudiantes que aprueban todas sus materias con cada nota pendiente
//   una desviación por debajo, igual o por encima de lo proyectado.
export function resumenPorEstudiante(proy, umbral) {
  const grupos = [...agrupar(conNotas(proy), (f) => `${f.periodo}|${f.cedula}`).values()];
  const porCategoria = Object.fromEntries(CATEGORIAS.slice(0, -1).map((c) => [c, 0]));
  const perdidas = [0, 0, 0, 0]; // 0, 1, 2, 3 o más
  const pTodo = [];
  const rendimiento = [];
  let peligro = 0;
  let alerta = 0;
  const esc = { baja: 0, base: 0, alta: 0 };
  for (const x of grupos) {
    const peor = x.reduce((m, f) => Math.min(m, CATEGORIAS.indexOf(f.categoria)), CATEGORIAS.length - 2);
    porCategoria[CATEGORIAS[peor]]++;
    if (x.some((f) => EN_PELIGRO.has(f.categoria))) peligro++;
    if (x.some((f) => f.alerta_interciclo)) alerta++;
    pTodo.push(x.reduce((s, f) => s * f.prob_aprobar, 1));
    const dist = poissonBinomial(x.map((f) => 1 - f.prob_aprobar));
    dist.forEach((v, k) => { perdidas[Math.min(k, 3)] += v; });
    const rend = media(x.map((f) => f.rendimiento_actual).filter(esNum));
    if (esNum(rend)) rendimiento.push(rend);
    if (x.every((f) => f.proy_baja >= umbral)) esc.baja++;
    if (x.every((f) => f.proyeccion >= umbral)) esc.base++;
    if (x.every((f) => f.proy_alta >= umbral)) esc.alta++;
  }
  const n = grupos.length;
  const esperados = pTodo.reduce((s, v) => s + v, 0);
  const dist = poissonBinomial(pTodo);
  return {
    estudiantes: n,
    por_categoria: porCategoria,
    en_peligro: peligro,
    alerta_interciclo: alerta,
    aprueban_todo_esperados: r(esperados, 1),
    aprueban_todo_min_90: cuantilDiscreto(dist, 0.05),
    aprueban_todo_max_90: cuantilDiscreto(dist, 0.95),
    tasa_aprueban_todo: n ? r((esperados / n) * 100, 1) : null,
    pierden_alguna_esperados: r(n - esperados, 1),
    perdidas_esperadas: perdidas.map((v, k) => ({ materias: k === 3 ? "3 o más" : String(k), estudiantes: r(v, 1) })),
    rendimiento_promedio: rendimiento,
    escenarios: [
      { escenario: "Pesimista (−1σ)", aprueban: esc.baja, total: n },
      { escenario: "Base (proyección)", aprueban: esc.base, total: n },
      { escenario: "Optimista (+1σ)", aprueban: esc.alta, total: n },
    ],
  };
}

// ---------------------------------------------------------------------------
// Simulador y escenarios
// ---------------------------------------------------------------------------

// fila proyectada + notas hipotéticas (/100) para los pendientes -> nota final
export function simularEstudiante(fila, notasPendientes, umbral) {
  let total = fila.acumulado;
  for (const c of COMP_KEYS) {
    if (!fila.componentes_registrados.includes(c)) total += ((notasPendientes[c] ?? 0) * PESO[c]) / 100;
  }
  return { nota_final: r(total, 2), aprueba: total >= umbral };
}

export function escenarios(proy, umbral) {
  const g = conNotas(proy);
  return [
    { escenario: "Pesimista (−1σ)", aprueban: g.filter((f) => f.proy_baja >= umbral).length, total: g.length },
    { escenario: "Base (proyección)", aprueban: g.filter((f) => f.proyeccion >= umbral).length, total: g.length },
    { escenario: "Optimista (+1σ)", aprueban: g.filter((f) => f.proy_alta >= umbral).length, total: g.length },
  ];
}

// ---------------------------------------------------------------------------
// Calibración con histórico (semestres completos)
// ---------------------------------------------------------------------------

// Con registros que tengan las 4 notas, estima por tipo la pendiente k de
// (2da mitad centrada por curso) ~ (1ra mitad centrada por curso) y su sigma
// residual: AII desde AI, EF desde EI. Menos de minN registros: parámetros base.
export function calibrar(historico, base = parametrosPorDefecto(), minN = 30) {
  const par = structuredClone(base);
  const h = historico.filter((f) => f.calificable !== false && COMP_KEYS.every((c) => esNum(f[c])));
  if (h.length < minN) {
    par.fuente = `valores por defecto (histórico insuficiente: ${h.length} registros completos, se requieren ${minN})`;
    return par;
  }
  const grupos = [...agrupar(h, (f) => `${f.periodo}|${f.nrc}`).values()];
  const fuentes = [];
  for (const [tipo, xc, yc] of [["aprov", "AI", "AII"], ["examen", "EI", "EF"]]) {
    const xs = [];
    const ys = [];
    for (const g of grupos) {
      const mx = media(g.map((f) => f[xc]));
      const my = media(g.map((f) => f[yc]));
      for (const f of g) {
        xs.push(f[xc] - mx);
        ys.push(f[yc] - my);
      }
    }
    const vx = xs.reduce((s, v) => s + v * v, 0);
    if (vx <= 1e-9) continue;
    const k = clip(xs.reduce((s, v, i) => s + v * ys[i], 0) / vx, 0, 1);
    const ss = ys.reduce((s, y, i) => s + (y - k * xs[i]) ** 2, 0);
    const sdr = Math.sqrt(ss / Math.max(xs.length - 2, 1));
    par.k[tipo] = r(k, 3);
    par.sigma_fija[tipo] = r(clip(sdr, par.sigma_min, par.sigma_max), 2);
    fuentes.push(`${tipo}: k=${k.toFixed(2)}, σ=${sdr.toFixed(1)}`);
  }
  par.fuente = `calibrado con ${h.length} registros históricos (${fuentes.join("; ")})`;
  return par;
}
