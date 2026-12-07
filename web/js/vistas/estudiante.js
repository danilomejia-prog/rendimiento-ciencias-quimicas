// Estudiante: búsqueda, materias con su proyección y simulador de notas pendientes.
import { html, poner, $, $$ } from "../dom.js";
import { n, pct, prob } from "../formato.js";
import { barraLectura, celdaInterciclo, chipCategoria, ejeLectura } from "../graficos.js";
import { bloqueSinNotas, bloqueVacio, cabecera, enlace } from "./comunes.js";
import { COMPONENTES, EN_PELIGRO, simularEstudiante } from "../proyeccion.js";

const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function montar(raiz, ctx) {
  const d = ctx.datos();
  if (!d || !d.g.registros) {
    poner(raiz, html`${cabecera("Estudiante")}${!d ? bloqueSinNotas("Carga las notas de un periodo para buscar a un estudiante y simular sus notas pendientes.") : bloqueVacio("Aún no hay estudiantes", "Carga las notas de un periodo para buscar a un estudiante y simular sus notas pendientes.")}`);
    return;
  }
  const par = ctx.estado.par;
  const umbral = par.umbral;
  const personas = [...new Map(d.proy.map((f) => [f.cedula, { cedula: f.cedula, estudiante: f.estudiante, codigo: f.codigo }])).values()]
    .sort((a, b) => a.estudiante.localeCompare(b.estudiante, "es"));
  const id = ctx.param("id", "");

  poner(raiz, html`
    ${cabecera("Estudiante", "Busca por nombre o cédula para ver sus materias y probar qué nota necesita en lo que falta.")}
    <div class="barra-filtros">
      <div class="campo campo--ancho"><label for="b-est">Nombre o cédula</label>
        <input id="b-est" name="q" type="search" autocomplete="off" inputmode="search" placeholder="Apellido, nombre o cédula" value="${ctx.param("q", "")}" aria-controls="resultados-est"></div>
    </div>
    <div id="resultados-est" data-region="resultados" aria-live="polite"></div>
    <div data-region="ficha"></div>
  `);

  const pintarResultados = () => {
    const q = norm(ctx.param("q", "")).trim();
    const reg = $('[data-region="resultados"]', raiz);
    if (!q) { reg.innerHTML = ""; return; }
    const hallados = personas.filter((p) => norm(p.estudiante).includes(q) || p.cedula.includes(q));
    if (!hallados.length) {
      poner(reg, html`<p class="ayuda">Nadie coincide con “${ctx.param("q", "")}”. Prueba con el apellido o con los dígitos de la cédula.</p>`);
      return;
    }
    poner(reg, html`<p class="resultado">${n(hallados.length, 0)} ${hallados.length === 1 ? "coincidencia" : "coincidencias"}${hallados.length > 12 ? ", se muestran 12" : ""}.</p>
      <ul class="resultados">${hallados.slice(0, 12).map((p) => html`<li><a href="${enlace("estudiante", "id=" + p.cedula + "&q=" + encodeURIComponent(ctx.param("q", "")))}"${p.cedula === id ? ' aria-current="true"' : ""}>${p.estudiante}</a><span class="medido">${p.cedula}</span></li>`)}</ul>`);
  };

  const pintarFicha = () => {
    const reg = $('[data-region="ficha"]', raiz);
    if (!id) {
      poner(reg, html`<div class="vacio vacio--tabla"><h2>Elige un estudiante</h2><p>Escribe parte del nombre o la cédula y elige una coincidencia de la lista.</p></div>`);
      return;
    }
    const filas = d.proy.filter((f) => f.cedula === id);
    if (!filas.length) {
      poner(reg, html`<div class="vacio vacio--tabla" role="status"><h2>No se encontró ese estudiante en este periodo</h2><p>Cambia el periodo en la barra superior o busca de nuevo.</p></div>`);
      return;
    }
    const e = d.re.find((x) => x.cedula === id);
    const f0 = filas[0];
    poner(reg, html`
      <section class="seccion" aria-labelledby="h-ficha">
        <h2 id="h-ficha">${f0.estudiante}</h2>
        <p class="ayuda"><span class="medido">${f0.cedula}</span>${f0.codigo ? html`, código <span class="medido">${f0.codigo}</span>` : ""}</p>
        ${e ? html`<dl class="cifras cifras--cuatro">
          <div class="cifra"><dt>Materias con notas</dt><dd><span class="medido cifra__valor">${n(e.materias, 0)}</span></dd></div>
          <div class="cifra"><dt>En peligro</dt><dd><span class="medido cifra__valor">${n(e.materias_en_peligro, 0)}</span></dd></div>
          <div class="cifra"><dt>Pérdidas esperadas</dt><dd><span class="medido cifra__valor">${n(e.perdidas_esperadas, 1)}</span></dd></div>
          <div class="cifra"><dt>Prob. de aprobar todo</dt><dd><span class="medido cifra__valor">${prob(e.prob_aprobar_todo)}</span></dd></div>
        </dl>` : ""}
        <div class="tabla-marco" tabindex="0" role="region" aria-label="Materias del estudiante, se desplaza horizontalmente">
          <table class="tabla tabla--firma tabla--est-materias">
            <caption class="visually-hidden">Materias del estudiante</caption>
            <colgroup><col class="c-nombre"><col class="c-acum"><col class="c-lectura"><col class="c-necesita"><col class="c-cat"><col class="c-prob"><col class="c-inter"></colgroup>
            <thead><tr><th scope="col">Materia</th><th scope="col" class="num">Acumulado</th><th scope="col" class="th-lectura"><span class="visually-hidden">Lectura de 0 a 100</span>${ejeLectura(umbral)}</th><th scope="col" class="num">Necesita en lo que resta</th><th scope="col">Categoría</th><th scope="col" class="num">Probabilidad</th><th scope="col" class="num">Interciclo</th></tr></thead>
            <tbody>${filas.map((f) => html`<tr>
              <th scope="row" class="td-nombre">${f.curso}<span class="sub">NRC <span class="medido">${f.nrc}</span>, grupo ${f.grupo}</span></th>
              <td class="num medido td-acum">${f.categoria === "Sin notas" ? "sin notas" : n(f.acumulado, 1)}</td>
              <td class="td-lectura">${barraLectura(f, umbral)}</td>
              <td class="num medido">${f.categoria === "Sin notas" ? "sin dato" : f.necesita_pct_restante === null ? "sin dato" : f.necesita_puntos === 0 ? "ya alcanzó" : pct(f.necesita_pct_restante)}</td>
              <td>${chipCategoria(f.categoria)}</td>
              <td class="num medido td-prob">${f.categoria === "Sin notas" ? "sin dato" : prob(f.prob_aprobar)}</td>
              <td class="num td-inter">${celdaInterciclo(f, par)}</td></tr>`)}</tbody>
          </table>
        </div>
      </section>

      <section class="seccion" aria-labelledby="h-sim">
        <h2 id="h-sim">Simulador por materia</h2>
        <p class="ayuda">Mueve cada control para probar una nota en lo que falta. Parte de la nota que se espera para ese estudiante.</p>
        <div class="simuladores">${filas.filter((f) => f.categoria !== "Sin notas").map((f, i) => simulador(f, i, umbral, par))}</div>
      </section>`);

    $$("[data-sim]", reg).forEach((form) => {
      const f = filas.find((x) => x.nrc === form.dataset.sim);
      const actualizar = () => {
        const notas = {};
        $$("input[type=range]", form).forEach((r) => {
          notas[r.dataset.comp] = Number(r.value);
          $(`output[for="${r.id}"]`, form).textContent = n(Number(r.value), 0);
        });
        const s = simularEstudiante(f, notas, umbral);
        $("[data-final]", form).textContent = n(s.nota_final, 2);
        const chip = $("[data-veredicto]", form);
        chip.textContent = s.aprueba ? "Aprueba" : "No aprueba";
        chip.className = `chip ${s.aprueba ? "chip--asegurado" : "chip--critico"}`;
      };
      form.addEventListener("input", actualizar);
      form.addEventListener("submit", (ev) => ev.preventDefault());
      actualizar();
    });
  };

  const buscador = $("#b-est", raiz);
  buscador.addEventListener("input", () => {
    ctx.guardarParams({ q: buscador.value });
    pintarResultados();
  });
  pintarResultados();
  pintarFicha();
}

function simulador(f, i, umbral, par) {
  const pend = f.componentes_pendientes;
  const peligro = EN_PELIGRO.has(f.categoria);
  const necesita = f.necesita_puntos === 0
    ? "Ya alcanzó el umbral con lo registrado."
    : `Necesita ${n(f.necesita_puntos, 1)} puntos de los ${n(f.peso_restante, 0)} que quedan, es decir ${pct(f.necesita_pct_restante)} de lo que resta.`;
  return html`<form class="simulador" data-sim="${f.nrc}" aria-labelledby="sim-t-${i}">
    <div class="simulador__cab">
      <h3 id="sim-t-${i}">${f.curso}</h3>
      ${chipCategoria(f.categoria)}
    </div>
    <p class="ayuda">${necesita} Acumulado <span class="medido">${n(f.acumulado, 1)}</span>, proyección <span class="medido">${n(f.proyeccion, 1)}</span>, probabilidad <span class="medido">${prob(f.prob_aprobar)}</span>.</p>
    ${f.alerta_interciclo ? html`<p class="ayuda">Lleva <span class="medido">${n(f.puntos_interciclo, 1)}</span> de 45 al interciclo, en la zona de alerta de la facultad (${n(par.umbral_interciclo, 0)} o menos). Por eso su categoría es como mínimo Riesgo alto.</p>` : ""}
    ${pend.length ? html`<div class="simulador__controles">${pend.map((c) => {
      const comp = COMPONENTES.find((x) => x.key === c);
      const ini = Math.round(f.esperado?.[c] ?? 60);
      return html`<div class="campo-rango"><label for="r-${i}-${c}">${comp.nombre} (${comp.peso} puntos)</label>
        <div class="rango"><input id="r-${i}-${c}" data-comp="${c}" type="range" min="0" max="100" step="1" value="${ini}"><output for="r-${i}-${c}" class="medido"></output></div></div>`;
    })}</div>` : html`<p class="ayuda">Todos los componentes de este curso ya están registrados.</p>`}
    <p class="simulador__resultado">Nota final resultante <span class="medido cifra__valor" data-final></span> <span data-veredicto class="chip"></span></p>
  </form>`;
}
