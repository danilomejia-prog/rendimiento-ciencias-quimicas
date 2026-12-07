// Panorama: cifras del periodo, categorías, histograma, escenarios, cursos y dispersión.
import { html, ordenar, poner, $, $$ } from "../dom.js";
import { n, pct, prob } from "../formato.js";
import { CATEGORIAS_ORDEN, barraApilada, barrasAprobados, chipCategoria, claseCat, dispersion, histograma, montarGrafico } from "../graficos.js";
import { bloqueSinNotas, bloqueVacio, cabecera, cifra, enlace, siguienteOrden, thOrden } from "./comunes.js";

const ETIQ_PERDIDAS = ["Ninguna", "1 materia", "2 materias", "3 o más"];

const CLAVES = {
  curso: (r) => r.curso,
  n: (r) => r.n,
  tasa: (r) => r.tasa_aprobacion_esperada,
  peligro: (r) => r.en_peligro,
  prom: (r) => r.promedio_actual,
};

export function montar(raiz, ctx) {
  const d = ctx.datos();
  const p = ctx.periodo();
  if (!d || !d.g.registros) {
    poner(raiz, html`${cabecera("Panorama")}${!d ? bloqueSinNotas("Cuando haya notas cargadas verás aquí cuántos estudiantes aprobarían y quiénes están en peligro.") : bloqueVacio("Sin notas en este periodo", "Cuando haya notas cargadas verás aquí cuántos estudiantes aprobarían y quiénes están en peligro.")}`);
    return;
  }
  const { g, rc, pe, proy } = d;
  const par = ctx.estado.par;
  const umbral = par.umbral;
  const puntos = proy.filter((f) => f.categoria !== "Sin notas" && typeof f.AI === "number" && typeof f.EI === "number");
  const tipo = p.tipo === "historico" ? "histórico" : "actual";

  poner(raiz, html`
    ${cabecera("Panorama", `Periodo ${p.id}, ${tipo}. Proyección con umbral ${n(umbral, 0)}.`)}
    <dl class="cifras" aria-label="Cifras del periodo">
      ${cifra("Estudiantes", n(pe.estudiantes, 0))}
      ${cifra("Cursos", n(g.cursos, 0))}
      ${cifra("Aprobarían todas sus materias", n(pe.aprueban_todo_esperados, 0), `Intervalo de 90 %: ${n(pe.aprueban_todo_min_90, 0)} a ${n(pe.aprueban_todo_max_90, 0)} de ${n(pe.estudiantes, 0)} estudiantes`, true)}
      ${cifra("Perderían al menos una materia", n(pe.estudiantes - Math.round(pe.aprueban_todo_esperados), 0), `${pct(100 - pe.tasa_aprueban_todo)} de los estudiantes`, "dos")}
      ${cifra("Estudiantes en peligro", n(pe.en_peligro, 0), "Con al menos una materia en riesgo alto, crítico o sin posibilidad.", "tres")}
      ${par.regla_interciclo === false
        ? cifra("Regla del interciclo", "Desactivada", "Se activa en la pestaña Modelo.", "tres")
        : cifra(`Con ${n(par.umbral_interciclo, 0)} o menos al interciclo`, n(pe.alerta_interciclo, 0), `estudiantes con al menos una materia en ${n(par.umbral_interciclo, 0)} o menos de 45 entre Aprovechamiento I y Examen Interciclo.`, "tres")}
    </dl>

    <div class="rejilla-2">
      <section class="panel" aria-labelledby="h-cat">
        <h2 id="h-cat">Estudiantes por categoría de riesgo</h2>
        <p class="ayuda">Cada estudiante cuenta una vez, según su materia más comprometida.</p>
        ${barraApilada(CATEGORIAS_ORDEN.map((c) => ({ cat: c, valor: pe.por_categoria[c] ?? 0 })), pe.estudiantes)}
        <table class="tabla tabla--leyenda">
          <caption class="visually-hidden">Conteo de estudiantes por categoría</caption>
          <thead><tr><th scope="col">Categoría</th><th scope="col" class="num">Estudiantes</th><th scope="col" class="num">Parte</th></tr></thead>
          <tbody>${CATEGORIAS_ORDEN.filter((c) => (pe.por_categoria[c] ?? 0) > 0).map((c) => html`<tr>
            <td><span class="sw sw--${claseCat(c)}" aria-hidden="true"></span>${chipCategoria(c)}</td>
            <td class="num medido">${n(pe.por_categoria[c], 0)}</td>
            <td class="num medido">${pct((pe.por_categoria[c] / pe.estudiantes) * 100)}</td></tr>`)}</tbody>
        </table>
      </section>

      <section class="panel" aria-labelledby="h-perd">
        <h2 id="h-perd">Materias que perderían</h2>
        <p class="ayuda">Cuántos estudiantes se espera que pierdan ninguna, una, dos o tres o más materias este ciclo.</p>
        <ul class="escenarios">
          ${pe.perdidas_esperadas.map((e, i) => html`<li><span class="escenarios__nombre">${ETIQ_PERDIDAS[i] ?? e.materias}</span>
            <svg class="escenarios__barra" width="100%" height="14" role="img" aria-label="${ETIQ_PERDIDAS[i] ?? e.materias}: ${n(e.estudiantes, 0)} de ${n(pe.estudiantes, 0)}"><rect class="l-pista" x="0" y="0" width="100%" height="14"/><rect class="barra--cool-fija" x="0" y="0" width="${pe.estudiantes ? (e.estudiantes / pe.estudiantes) * 100 : 0}%" height="14"/></svg>
            <span class="medido num">${n(e.estudiantes, 0)} de ${n(pe.estudiantes, 0)}</span><span class="medido num">${pct(pe.estudiantes ? (e.estudiantes / pe.estudiantes) * 100 : null)}</span></li>`)}
        </ul>
      </section>
    </div>

    <section class="panel" aria-labelledby="h-esc">
      <h2 id="h-esc">Escenarios de aprobación</h2>
      <p class="ayuda">Estudiantes que aprobarían todas sus materias si cada nota pendiente sale una desviación por debajo, igual o por encima de lo proyectado.</p>
      <ul class="escenarios">
        ${pe.escenarios.map((e) => html`<li><span class="escenarios__nombre">${e.escenario}</span>
          <svg class="escenarios__barra" width="100%" height="14" role="img" aria-label="${e.escenario}: ${e.aprueban} de ${e.total}"><rect class="l-pista" x="0" y="0" width="100%" height="14"/><rect class="barra--cool-fija" x="0" y="0" width="${e.total ? (e.aprueban / e.total) * 100 : 0}%" height="14"/></svg>
          <span class="medido num">${n(e.aprueban, 0)} de ${n(e.total, 0)}</span><span class="medido num">${pct(e.total ? (e.aprueban / e.total) * 100 : null)}</span></li>`)}
      </ul>
    </section>

    <section class="panel" aria-labelledby="h-hist">
      <h2 id="h-hist">Rendimiento actual por estudiante</h2>
      <p class="ayuda">Cada barra cuenta estudiantes por su rendimiento promedio sobre lo ya evaluado en sus materias (0 a 100). La línea marca el umbral de aprobación.</p>
      <div data-grafico="hist"></div>
    </section>

    <section aria-labelledby="h-cursos" class="seccion">
      <h2 id="h-cursos">Cursos</h2>
      <p class="ayuda">Por materia inscrita (un estudiante en cinco materias cuenta cinco veces): se esperan ${n(g.aprobaciones_esperadas, 0)} aprobaciones de ${n(g.registros, 0)}, ${pct(g.tasa_aprobacion_esperada)}. Elige un curso para ver la lectura de riesgo de cada estudiante.</p>
      <div class="tabla-marco" tabindex="0" role="region" aria-label="Tabla de cursos, se desplaza horizontalmente"><div data-tabla="cursos"></div></div>
    </section>

    <section class="panel" aria-labelledby="h-disp">
      <h2 id="h-disp">Aprovechamiento I contra Examen Interciclo</h2>
      <p class="ayuda">Un punto por estudiante en cada materia con ambas notas. Pasa el puntero o usa las flechas para ver quién es.</p>
      ${puntos.length ? html`<div data-grafico="disp"></div>
      <ul class="leyenda-cat" aria-label="Colores por categoría">${CATEGORIAS_ORDEN.filter((c) => puntos.some((q) => q.categoria === c)).map((c) => html`<li><span class="sw sw--${claseCat(c)}" aria-hidden="true"></span>${c}</li>`)}</ul>`
        : html`<p class="ayuda">Ninguna materia tiene las dos notas todavía.</p>`}
    </section>
  `);

  montarGrafico($('[data-grafico="hist"]', raiz), (w) => histograma(w, pe.rendimiento_promedio, umbral, 5, "estudiantes"));
  const disp = $('[data-grafico="disp"]', raiz);
  if (disp) montarGrafico(disp, (w) => dispersion(w, puntos));

  const pintarTabla = () => {
    const orden = ctx.param("ord", "tasa");
    const dir = ctx.param("dir", "asc");
    const filas = ordenar(rc, CLAVES[orden] ?? CLAVES.tasa, dir);
    poner($('[data-tabla="cursos"]', raiz), html`
      <table class="tabla tabla--cursos">
        <caption class="visually-hidden">Cursos del periodo, ordenables por columna</caption>
        <thead><tr>
          ${thOrden("Curso", "curso", orden, dir)}
          ${thOrden("Estudiantes", "n", orden, dir, "num")}
          ${thOrden("Tasa esperada", "tasa", orden, dir, "num")}
          <th scope="col" class="num">Aprobados, intervalo 90 %</th>
          ${thOrden("En peligro", "peligro", orden, dir, "num")}
          ${thOrden("Promedio actual", "prom", orden, dir, "num")}
        </tr></thead>
        <tbody>${filas.map((r) => html`<tr class="fila-enlace">
          <th scope="row"><a class="enlace-fila" href="${enlace("cursos", "nrc=" + r.nrc)}">${r.curso}</a><span class="sub">NRC <span class="medido">${r.nrc}</span>, grupo ${r.grupo}. ${r.docente}</span></th>
          <td class="num medido">${n(r.n, 0)}</td>
          <td class="num medido">${pct(r.tasa_aprobacion_esperada)}</td>
          <td class="num medido">${n(r.aprobados_min_90, 0)} a ${n(r.aprobados_max_90, 0)} de ${n(r.n, 0)}</td>
          <td class="num medido">${n(r.en_peligro, 0)}</td>
          <td class="num medido">${n(r.promedio_actual, 1)}</td></tr>`)}</tbody>
      </table>`);
    $$("tr.fila-enlace", raiz).forEach((tr) => tr.addEventListener("click", (ev) => {
      if (ev.target.closest("a")) return;
      tr.querySelector("a").click();
    }));
  };
  pintarTabla();
  raiz.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-orden]");
    if (!b) return;
    const clave = b.dataset.orden;
    const dir = siguienteOrden(ctx.param("ord", "tasa"), ctx.param("dir", "asc"), clave, clave === "curso" ? "asc" : clave === "tasa" ? "asc" : "desc");
    ctx.guardarParams({ ord: clave, dir });
    pintarTabla();
    $(`[data-foco="th-${clave}"]`, raiz)?.focus();
  });
}
