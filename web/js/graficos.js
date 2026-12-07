// Gráficos en SVG escritos a mano. Los colores salen de clases CSS que usan tokens (app.css).
// Convención: azul frío = lectura o proyección; ámbar = selección actual; ok/bad solo para estado.

import { html, crudo, esc } from "./dom.js";
import { n, pct, prob } from "./formato.js";

export const CATEGORIAS_ORDEN = ["Sin posibilidad", "Crítico", "Riesgo alto", "Riesgo moderado", "Bajo riesgo", "Aprobado asegurado"];

const CLASES = {
  "Sin posibilidad": "sin-posibilidad",
  "Crítico": "critico",
  "Riesgo alto": "riesgo-alto",
  "Riesgo moderado": "riesgo-moderado",
  "Bajo riesgo": "bajo-riesgo",
  "Aprobado asegurado": "asegurado",
  "Sin notas": "sin-notas",
};
export const claseCat = (c) => CLASES[c] ?? "sin-notas";

export function chipCategoria(cat) {
  return html`<span class="chip chip--${claseCat(cat)}">${cat}</span>`;
}

// Puntos al interciclo (/45) y, si cae en la alerta de la facultad, la marca "≤ 27".
export function celdaInterciclo(f, par) {
  if (f.puntos_interciclo === null || f.puntos_interciclo === undefined) return html`<span class="tenue">no aplica</span>`;
  return html`<span class="medido">${n(f.puntos_interciclo, 1)} de 45</span>${f.alerta_interciclo ? html` <span class="chip chip--alerta" title="Con ${n(par.umbral_interciclo, 0)} puntos o menos de 45 al interciclo hay más riesgo de perder">≤ ${n(par.umbral_interciclo, 0)}</span>` : ""}`;
}

const clip = (x, a, b) => Math.min(b, Math.max(a, x));

// ---------------------------------------------------------------------------
// La lectura de riesgo (firma): una fila por estudiante, escala 0 a 100.
// Barra sólida = acumulado; franja azul = rango proyectado; marca azul = proyección;
// línea vertical = umbral. Todo en porcentajes del ancho, así llena cualquier celda.
// ---------------------------------------------------------------------------

export function barraLectura(f, umbral) {
  const sinNotas = f.categoria === "Sin notas";
  const acum = clip(f.acumulado ?? 0, 0, 100);
  const alcance = clip(f.peso_restante ?? 0, 0, 100 - acum);
  const lo = clip(f.proy_baja ?? acum, 0, 100);
  const hi = clip(f.proy_alta ?? acum, 0, 100);
  const proy = clip(f.proyeccion ?? acum, 0, 100);
  const u = clip(umbral, 0, 100);
  const etiqueta = sinNotas
    ? "Sin notas registradas"
    : `Acumulado ${n(f.acumulado, 1)} de 100. Proyección ${n(f.proyeccion, 1)}, rango ${n(f.proy_baja, 1)} a ${n(f.proy_alta, 1)}. Umbral ${n(umbral, 0)}.`;
  return html`<svg class="lectura" width="100%" height="44" role="img" aria-label="${etiqueta}">
    <rect class="l-pista" x="0" y="17" width="100%" height="10"/>
    ${sinNotas ? "" : html`
    <rect class="l-alcance" x="${acum}%" y="17" width="${alcance}%" height="10"/>
    <rect class="l-rango" x="${lo}%" y="11" width="${Math.max(hi - lo, 0)}%" height="22"/>
    <rect class="l-acum" x="0" y="17" width="${acum}%" height="10"/>
    <line class="l-proy" x1="${proy}%" x2="${proy}%" y1="6" y2="38"/>`}
    <line class="l-umbral" x1="${u}%" x2="${u}%" y1="0" y2="44"/>
    <line class="l-regla" x1="0" x2="100%" y1="43.5" y2="43.5"/>
  </svg>`;
}

// Escala 0 a 100 para el encabezado de la columna de lecturas.
export function ejeLectura(umbral) {
  const marcas = [0, 20, 40, 60, 80, 100].filter((v) => Math.abs(v - umbral) > 7);
  const ancla = (v) => (v === 0 ? "start" : v === 100 ? "end" : "middle");
  return html`<svg class="eje-lectura" width="100%" height="24" aria-hidden="true">
    ${marcas.map((v) => html`<text class="t-eje" x="${v}%" y="16" text-anchor="${ancla(v)}">${v}</text>`)}
    <text class="t-umbral" x="${clip(umbral, 0, 100)}%" y="16" text-anchor="middle">Umbral ${n(umbral, 0)}</text>
    <line class="l-umbral" x1="${clip(umbral, 0, 100)}%" x2="${clip(umbral, 0, 100)}%" y1="20" y2="24"/>
  </svg>`;
}

export function leyendaLectura() {
  return html`<ul class="leyenda-lectura" aria-label="Cómo leer la barra">
    <li><svg width="28" height="14" aria-hidden="true"><rect class="l-acum" x="0" y="2" width="28" height="10"/></svg>Acumulado</li>
    <li><svg width="28" height="14" aria-hidden="true"><rect class="l-rango" x="0" y="0" width="28" height="14"/></svg>Rango proyectado</li>
    <li><svg width="28" height="14" aria-hidden="true"><line class="l-proy" x1="14" x2="14" y1="0" y2="14"/></svg>Proyección</li>
    <li><svg width="28" height="14" aria-hidden="true"><rect class="l-alcance" x="0" y="2" width="28" height="10"/></svg>Hasta dónde puede llegar</li>
    <li><svg width="28" height="14" aria-hidden="true"><line class="l-umbral" x1="14" x2="14" y1="0" y2="14"/></svg>Umbral</li>
  </ul>`;
}

// ---------------------------------------------------------------------------
// Cupos: composición de la demanda esperada de una materia en una barra.
// Repitentes, promovidos y nuevos van seguidos; la línea vertical marca a quienes cursan hoy.
// Todas las filas comparten la escala (maximo), así las barras se pueden comparar.
// ---------------------------------------------------------------------------

export function barraDemanda(f, maximo) {
  const m = Math.max(maximo, 1);
  const x = (v) => clip((v / m) * 100, 0, 100);
  const rep = x(f.repitentes_esperados);
  const pro = x(f.promovidos_esperados);
  const nue = x(f.nuevos);
  const hoy = x(f.matriculados_actuales);
  const etiqueta = `Demanda esperada ${n(f.demanda_esperada, 1)}: ${n(f.repitentes_esperados, 1)} repitentes, ${n(f.promovidos_esperados, 1)} promovidos y ${n(f.nuevos, 0)} nuevos. Hoy cursan ${n(f.matriculados_actuales, 0)}.`;
  return html`<svg class="lectura" width="100%" height="28" role="img" aria-label="${etiqueta}">
    <rect class="l-pista" x="0" y="9" width="100%" height="10"/>
    <rect class="d-rep" x="0" y="9" width="${rep}%" height="10"/>
    <rect class="d-pro" x="${rep}%" y="9" width="${pro}%" height="10"/>
    ${nue > 0 ? html`<rect class="d-nue" x="${rep + pro}%" y="9" width="${nue}%" height="10"/>` : ""}
    ${f.matriculados_actuales > 0 ? html`<line class="l-umbral" x1="${hoy}%" x2="${hoy}%" y1="2" y2="26"/>` : ""}
  </svg>`;
}

export function leyendaDemanda() {
  return html`<ul class="leyenda-lectura" aria-label="Cómo leer la barra de composición">
    <li><svg width="28" height="14" aria-hidden="true"><rect class="d-rep" x="0" y="2" width="28" height="10"/></svg>Repitentes</li>
    <li><svg width="28" height="14" aria-hidden="true"><rect class="d-pro" x="0" y="2" width="28" height="10"/></svg>Promovidos</li>
    <li><svg width="28" height="14" aria-hidden="true"><rect class="d-nue" x="0" y="2" width="28" height="10"/></svg>Nuevos</li>
    <li><svg width="28" height="14" aria-hidden="true"><line class="l-umbral" x1="14" x2="14" y1="0" y2="14"/></svg>Matriculados hoy</li>
  </ul>`;
}

// ---------------------------------------------------------------------------
// Barra apilada horizontal (partes de un todo)
// ---------------------------------------------------------------------------

export function barraApilada(items, total) {
  let x = 0;
  const segs = items.filter((i) => i.valor > 0).map((i) => {
    const w = total ? (i.valor / total) * 100 : 0;
    const s = html`<rect class="seg seg--${claseCat(i.cat)}" x="${x}%" y="0" width="${w}%" height="28"><title>${i.cat}: ${n(i.valor, 0)}</title></rect>`;
    x += w;
    return s;
  });
  return html`<svg class="apilada" width="100%" height="28" role="img" aria-label="Distribución por categoría de riesgo, ${items.map((i) => `${i.cat} ${i.valor}`).join(", ")}">${segs}</svg>`;
}

// ---------------------------------------------------------------------------
// Utilidades de escala
// ---------------------------------------------------------------------------

function paso(max, divisiones = 4) {
  const crudoPaso = max / divisiones;
  const mag = 10 ** Math.floor(Math.log10(Math.max(crudoPaso, 1e-9)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * mag >= crudoPaso) return m * mag;
  return 10 * mag;
}

function ejeY(max, divisiones = 4) {
  const p = paso(max || 1, divisiones);
  const tope = Math.max(Math.ceil((max || 1) / p) * p, p);
  const marcas = [];
  for (let v = 0; v <= tope + 1e-9; v += p) marcas.push(v);
  return { tope, marcas };
}

const M = { l: 40, r: 10, t: 14, b: 30 };

// ---------------------------------------------------------------------------
// Histograma del rendimiento actual con la línea del umbral
// ---------------------------------------------------------------------------

export function histograma(ancho, valores, umbral, bin = 5, unidad = "registros") {
  const alto = 220;
  const W = ancho - M.l - M.r;
  const H = alto - M.t - M.b;
  const nb = Math.ceil(100 / bin);
  const cuentas = new Array(nb).fill(0);
  for (const v of valores) cuentas[Math.min(nb - 1, Math.max(0, Math.floor(v / bin)))]++;
  const { tope, marcas } = ejeY(Math.max(...cuentas, 1));
  const bw = W / nb;
  const grosor = Math.min(24, bw - 2);
  const items = [];
  const barras = cuentas.map((c, i) => {
    const h = (c / tope) * H;
    const x = M.l + i * bw + (bw - grosor) / 2;
    const lo = i * bin;
    const hi = Math.min(100, lo + bin);
    items.push({ x: x + grosor / 2, y: M.t + H - h, texto: `${n(c, 0)} ${unidad} con rendimiento actual de ${n(lo, 0)} a ${n(hi, 0)}` });
    return html`<rect class="barra barra--cool" data-i="${i}" x="${x}" y="${M.t + H - h}" width="${grosor}" height="${Math.max(h, 0)}"/>`;
  });
  const xu = M.l + (clip(umbral, 0, 100) / 100) * W;
  const svg = html`<svg class="grafico-svg" width="${ancho}" height="${alto}" viewBox="0 0 ${ancho} ${alto}" role="img" tabindex="0" aria-label="Histograma del rendimiento actual de ${n(valores.length, 0)} ${unidad}. Usa las flechas para recorrer las barras.">
    ${marcas.map((v) => html`<line class="rejilla" x1="${M.l}" x2="${M.l + W}" y1="${M.t + H - (v / tope) * H}" y2="${M.t + H - (v / tope) * H}"/><text class="t-eje num" x="${M.l - 6}" y="${M.t + H - (v / tope) * H + 4}" text-anchor="end">${n(v, 0)}</text>`)}
    ${barras}
    ${[0, 20, 40, 60, 80, 100].map((v) => html`<text class="t-eje num" x="${M.l + (v / 100) * W}" y="${alto - 8}" text-anchor="middle">${v}</text>`)}
    <line class="l-umbral" x1="${xu}" x2="${xu}" y1="${M.t - 4}" y2="${M.t + H}"/>
    <text class="t-umbral" x="${xu + 5}" y="${M.t + 6}">Umbral ${n(umbral, 0)}</text>
  </svg>`;
  return { svg, items, modo: "x" };
}

// ---------------------------------------------------------------------------
// Distribución del número de aprobados (Poisson-binomial), intervalo 90 % resaltado
// ---------------------------------------------------------------------------

export function barrasAprobados(ancho, dist, lo, hi) {
  const alto = 210;
  const W = ancho - M.l - M.r;
  const H = alto - M.t - M.b;
  const nn = dist.length;
  const pcts = dist.map((p) => p * 100);
  const { tope, marcas } = ejeY(Math.max(...pcts, 1));
  const bw = W / nn;
  const grosor = Math.max(2, Math.min(24, bw - 2));
  const cada = Math.ceil(nn / Math.max(2, Math.floor(W / 34)));
  const items = [];
  const barras = pcts.map((p, k) => {
    const h = (p / tope) * H;
    const x = M.l + k * bw + (bw - grosor) / 2;
    const dentro = k >= lo && k <= hi;
    items.push({ x: x + grosor / 2, y: M.t + H - h, texto: `${n(k, 0)} aprobados: probabilidad ${n(p, 1)} %${dentro ? ", dentro del intervalo de 90 %" : ""}` });
    return html`<rect class="barra ${dentro ? "barra--cool" : "barra--neutra"}" data-i="${k}" x="${x}" y="${M.t + H - h}" width="${grosor}" height="${Math.max(h, 0)}"/>`;
  });
  const svg = html`<svg class="grafico-svg" width="${ancho}" height="${alto}" viewBox="0 0 ${ancho} ${alto}" role="img" tabindex="0" aria-label="Probabilidad de cada número de aprobados, de 0 a ${nn - 1}. El intervalo de 90 % va de ${lo} a ${hi}. Usa las flechas para recorrer las barras.">
    ${marcas.map((v) => html`<line class="rejilla" x1="${M.l}" x2="${M.l + W}" y1="${M.t + H - (v / tope) * H}" y2="${M.t + H - (v / tope) * H}"/><text class="t-eje num" x="${M.l - 6}" y="${M.t + H - (v / tope) * H + 4}" text-anchor="end">${n(v, 0)} %</text>`)}
    ${barras}
    ${pcts.map((_, k) => (k % cada === 0 ? html`<text class="t-eje num" x="${M.l + k * bw + bw / 2}" y="${alto - 8}" text-anchor="middle">${k}</text>` : ""))}
  </svg>`;
  return { svg, items, modo: "x" };
}

// ---------------------------------------------------------------------------
// Dispersión AI contra EI, coloreada por categoría
// ---------------------------------------------------------------------------

export function dispersion(ancho, puntos) {
  const alto = Math.round(Math.min(Math.max(ancho * 0.72, 260), 380));
  const W = ancho - M.l - M.r;
  const H = alto - M.t - M.b;
  const X = (v) => M.l + (v / 100) * W;
  const Y = (v) => M.t + H - (v / 100) * H;
  const ord = [...puntos].sort((a, b) => a.AI - b.AI || a.EI - b.EI);
  const items = ord.map((p) => ({
    x: X(p.AI), y: Y(p.EI),
    texto: `${p.estudiante}, ${p.curso}: Aprovechamiento I ${n(p.AI, 1)}, Examen Interciclo ${n(p.EI, 1)}, ${p.categoria}`,
  }));
  const ticks = [0, 25, 50, 75, 100];
  const svg = html`<svg class="grafico-svg" width="${ancho}" height="${alto}" viewBox="0 0 ${ancho} ${alto}" role="img" tabindex="0" aria-label="Dispersión de Aprovechamiento I contra Examen Interciclo, ${n(puntos.length, 0)} notas de estudiante por materia. Usa las flechas para recorrer los puntos de izquierda a derecha.">
    ${ticks.map((v) => html`<line class="rejilla" x1="${M.l}" x2="${M.l + W}" y1="${Y(v)}" y2="${Y(v)}"/><line class="rejilla" x1="${X(v)}" x2="${X(v)}" y1="${M.t}" y2="${M.t + H}"/>
      <text class="t-eje num" x="${M.l - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text><text class="t-eje num" x="${X(v)}" y="${M.t + H + 16}" text-anchor="middle">${v}</text>`)}
    <text class="t-eje" x="${M.l + W}" y="${alto - 4}" text-anchor="end">Aprovechamiento I</text>
    <text class="t-eje" x="${M.l}" y="10" text-anchor="start">Examen Interciclo</text>
    ${ord.map((p, i) => html`<circle class="pt pt--${claseCat(p.categoria)}" data-i="${i}" cx="${X(p.AI)}" cy="${Y(p.EI)}" r="3.5"/>`)}
  </svg>`;
  return { svg, items, modo: "xy" };
}

// ---------------------------------------------------------------------------
// Montaje con ancho medido, redibujo al cambiar el tamaño y lectura por teclado
// ---------------------------------------------------------------------------

const RETARDO_HOVER = 800; // ms antes de mostrar el tooltip con el puntero; con teclado, 0

export function montarGrafico(el, dibujar) {
  el.classList.add("grafico");
  el.innerHTML = `<div class="grafico__lienzo"></div><div class="tip" role="tooltip" hidden></div><p class="grafico__lectura" aria-live="polite"></p>`;
  const lienzo = el.querySelector(".grafico__lienzo");
  const tip = el.querySelector(".tip");
  const lectura = el.querySelector(".grafico__lectura");
  let ancho = 0;
  let items = [];
  let modo = "x";
  let activo = -1;
  let temporizador = 0;

  const marcar = (i) => {
    lienzo.querySelectorAll(".is-activa").forEach((e) => e.classList.remove("is-activa"));
    if (i >= 0) lienzo.querySelector(`[data-i="${i}"]`)?.classList.add("is-activa");
  };
  const ocultar = () => { clearTimeout(temporizador); tip.hidden = true; };
  const mostrar = (i, conRetardo) => {
    activo = i;
    marcar(i);
    clearTimeout(temporizador);
    if (i < 0) { tip.hidden = true; lectura.textContent = ""; return; }
    lectura.textContent = items[i].texto;
    const poner = () => {
      tip.textContent = items[i].texto;
      tip.hidden = false;
      const w = el.clientWidth;
      const tw = tip.offsetWidth;
      tip.style.left = `${clip(items[i].x - tw / 2, 0, Math.max(0, w - tw))}px`;
      tip.style.top = `${Math.max(0, items[i].y - tip.offsetHeight - 10)}px`;
    };
    if (conRetardo) temporizador = setTimeout(poner, RETARDO_HOVER);
    else poner();
  };

  const enlazar = () => {
    const svg = lienzo.querySelector("svg");
    if (!svg) return;
    const cercano = (ev) => {
      const r = svg.getBoundingClientRect();
      const px = ev.clientX - r.left;
      const py = ev.clientY - r.top;
      let mejor = -1;
      let dmin = modo === "xy" ? 14 : Infinity;
      items.forEach((it, i) => {
        const d = modo === "xy" ? Math.hypot(it.x - px, it.y - py) : Math.abs(it.x - px);
        if (d < dmin) { dmin = d; mejor = i; }
      });
      return mejor;
    };
    svg.addEventListener("pointermove", (ev) => {
      const i = cercano(ev);
      if (i !== activo) mostrar(i, ev.pointerType === "mouse");
    });
    svg.addEventListener("pointerdown", (ev) => { const i = cercano(ev); if (i >= 0) mostrar(i, false); });
    svg.addEventListener("pointerleave", () => { if (document.activeElement !== svg) mostrar(-1); });
    svg.addEventListener("blur", () => mostrar(-1));
    svg.addEventListener("keydown", (ev) => {
      if (!items.length) return;
      let i = activo;
      if (ev.key === "ArrowRight" || ev.key === "ArrowUp") i = Math.min(items.length - 1, activo + 1);
      else if (ev.key === "ArrowLeft" || ev.key === "ArrowDown") i = Math.max(0, activo < 0 ? 0 : activo - 1);
      else if (ev.key === "Home") i = 0;
      else if (ev.key === "End") i = items.length - 1;
      else if (ev.key === "Escape") { mostrar(-1); return; }
      else return;
      ev.preventDefault();
      mostrar(i, false);
    });
  };

  const pintar = () => {
    const w = Math.max(260, Math.floor(el.clientWidth || 600));
    if (w === ancho) return;
    ancho = w;
    const r = dibujar(w);
    items = r.items;
    modo = r.modo;
    activo = -1;
    lienzo.innerHTML = r.svg.s;
    tip.hidden = true;
    lectura.textContent = "";
    enlazar();
  };
  pintar();
  if (typeof ResizeObserver !== "undefined") {
    let raf = 0;
    new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(pintar); }).observe(el);
  }
}

export { esc, pct, prob, crudo };
