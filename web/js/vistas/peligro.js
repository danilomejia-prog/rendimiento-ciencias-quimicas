// En peligro: registros con alta probabilidad de perder y estudiantes con varias materias en riesgo.
import { html, ordenar, poner, $ } from "../dom.js";
import { construirCsv, csvNum, descargar, n, pct, prob } from "../formato.js";
import { celdaInterciclo, chipCategoria } from "../graficos.js";
import { bloqueSinNotas, bloqueVacio, cabecera, enlace, opciones, siguienteOrden, thOrden } from "./comunes.js";
import { EN_PELIGRO } from "../proyeccion.js";

const CLAVES = {
  prob: (f) => f.prob_aprobar,
  nombre: (f) => f.estudiante,
  curso: (f) => f.curso,
  acum: (f) => f.acumulado,
  necesita: (f) => f.necesita_pct_restante,
  proy: (f) => f.proyeccion,
  inter: (f) => f.puntos_interciclo,
};

const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function montar(raiz, ctx) {
  const d = ctx.datos();
  if (!d || !d.g.registros) {
    poner(raiz, html`${cabecera("En peligro")}${!d ? bloqueSinNotas("Carga las notas de un periodo y aquí aparecerán los estudiantes con probabilidad baja de aprobar.") : bloqueVacio("No hay notas para evaluar el riesgo", "Carga las notas de un periodo y aquí aparecerán los estudiantes con probabilidad baja de aprobar.")}`);
    return;
  }
  const par = ctx.estado.par;
  const peligro = d.proy.filter((f) => EN_PELIGRO.has(f.categoria));
  const cursos = [...new Map(peligro.map((f) => [f.nrc, `${f.nrc} ${f.curso} (${f.grupo})`])).entries()].sort((a, b) => a[1].localeCompare(b[1], "es"));
  const docentes = [...new Set(peligro.map((f) => f.docente).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es")).map((x) => [x, x]);
  const cats = [["Sin posibilidad", "Sin posibilidad"], ["Crítico", "Crítico"], ["Riesgo alto", "Riesgo alto"]];

  poner(raiz, html`
    ${cabecera("En peligro", "Registros con probabilidad baja de aprobar, de la más baja a la más alta.")}
    <form class="barra-filtros" role="search" aria-label="Filtros" data-form="filtros" novalidate>
      <div class="campo"><label for="f-cat">Categoría</label><select id="f-cat" name="cat">${opciones(cats, ctx.param("cat", ""), "Todas")}</select></div>
      <div class="campo campo--ancho"><label for="f-curso">Curso</label><select id="f-curso" name="curso">${opciones(cursos, ctx.param("curso", ""), "Todos")}</select></div>
      <div class="campo campo--ancho"><label for="f-doc">Docente</label><select id="f-doc" name="doc">${opciones(docentes, ctx.param("doc", ""), "Todos")}</select></div>
      <div class="campo campo--ancho"><label for="f-q">Buscar estudiante</label><input id="f-q" name="q" type="search" autocomplete="off" inputmode="search" placeholder="Nombre o cédula" value="${ctx.param("q", "")}"></div>
      <div class="campo campo--accion"><label class="check" for="f-inter"><input id="f-inter" name="inter" type="checkbox" value="1"${ctx.param("inter", "") ? " checked" : ""}>Solo alerta interciclo</label></div>
      <div class="campo campo--accion"><button class="btn" type="button" data-accion="exportar">Exportar CSV</button></div>
    </form>
    <p class="resultado" role="status" aria-live="polite" data-resultado></p>

    <section class="seccion" aria-labelledby="h-reg">
      <h2 id="h-reg">Registros en peligro</h2>
      <div class="tabla-marco" tabindex="0" role="region" aria-label="Registros en peligro, se desplaza horizontalmente"><div data-tabla="registros"></div></div>
    </section>

    <section class="seccion" aria-labelledby="h-est">
      <h2 id="h-est">Estudiantes con más materias en peligro</h2>
      <p class="ayuda">Quienes tienen varias materias en riesgo van primero. Un clic abre la ficha del estudiante.</p>
      <div class="tabla-marco" tabindex="0" role="region" aria-label="Estudiantes en peligro, se desplaza horizontalmente"><div data-tabla="estudiantes"></div></div>
    </section>
  `);

  const filtrar = () => {
    const cat = ctx.param("cat", "");
    const nrc = ctx.param("curso", "");
    const doc = ctx.param("doc", "");
    const q = norm(ctx.param("q", "")).trim();
    const inter = Boolean(ctx.param("inter", ""));
    return peligro.filter((f) => (!inter || f.alerta_interciclo) && (!cat || f.categoria === cat) && (!nrc || f.nrc === nrc) && (!doc || f.docente === doc)
      && (!q || norm(f.estudiante).includes(q) || f.cedula.includes(q)));
  };

  let ultimas = [];
  const pintar = () => {
    const orden = ctx.param("ord", "prob");
    const dir = ctx.param("dir", "asc");
    ultimas = ordenar(filtrar(), CLAVES[orden] ?? CLAVES.prob, dir);
    $("[data-resultado]", raiz).textContent = `${n(ultimas.length, 0)} de ${n(peligro.length, 0)} registros en peligro.`;
    const TOPE = 500;
    const visibles = ultimas.slice(0, TOPE);
    poner($('[data-tabla="registros"]', raiz), ultimas.length ? html`
      <table class="tabla tabla--peligro">
        <caption class="visually-hidden">Registros en peligro</caption>
        <thead><tr>
          ${thOrden("Estudiante", "nombre", orden, dir)}
          ${thOrden("Curso", "curso", orden, dir)}
          ${thOrden("Acumulado", "acum", orden, dir, "num")}
          ${thOrden("Necesita en lo que resta", "necesita", orden, dir, "num")}
          ${thOrden("Proyección", "proy", orden, dir, "num")}
          <th scope="col">Categoría</th>
          ${thOrden("Probabilidad", "prob", orden, dir, "num")}
          ${thOrden("Interciclo", "inter", orden, dir, "num")}
        </tr></thead>
        <tbody>${visibles.map((f) => html`<tr>
          <th scope="row"><a href="${enlace("estudiante", "id=" + f.cedula)}">${f.estudiante}</a><span class="sub medido">${f.cedula}</span></th>
          <td>${f.curso}<span class="sub">NRC <span class="medido">${f.nrc}</span>, ${f.docente}</span></td>
          <td class="num medido">${n(f.acumulado, 1)}</td>
          <td class="num medido">${pct(f.necesita_pct_restante)}</td>
          <td class="num medido">${n(f.proyeccion, 1)}</td>
          <td>${chipCategoria(f.categoria)}</td>
          <td class="num medido">${prob(f.prob_aprobar)}</td>
          <td class="num">${celdaInterciclo(f, par)}</td></tr>`)}</tbody>
      </table>${ultimas.length > TOPE ? html`<p class="ayuda">Se muestran ${TOPE}. Afina los filtros o exporta el CSV para verlos todos.</p>` : ""}`
      : html`<div class="vacio vacio--tabla" role="status"><h3>Nada con esos filtros</h3><p>Quita algún filtro para volver a ver los registros en peligro.</p><button class="btn" type="button" data-accion="limpiar">Quitar filtros</button></div>`);

    const cedulas = new Set(ultimas.map((f) => f.cedula));
    const est = d.re.filter((e) => e.materias_en_peligro > 0 && cedulas.has(e.cedula)).slice(0, 200);
    poner($('[data-tabla="estudiantes"]', raiz), est.length ? html`
      <table class="tabla tabla--est">
        <caption class="visually-hidden">Estudiantes con materias en peligro</caption>
        <thead><tr><th scope="col">Estudiante</th><th scope="col" class="num">Materias en peligro</th><th scope="col" class="num">Materias con notas</th><th scope="col" class="num">Pérdidas esperadas</th><th scope="col" class="num">Prob. de aprobar todo</th><th scope="col">Peor materia</th></tr></thead>
        <tbody>${est.map((e) => html`<tr>
          <th scope="row"><a href="${enlace("estudiante", "id=" + e.cedula)}">${e.estudiante}</a><span class="sub medido">${e.cedula}</span></th>
          <td class="num medido">${n(e.materias_en_peligro, 0)}</td>
          <td class="num medido">${n(e.materias, 0)}</td>
          <td class="num medido">${n(e.perdidas_esperadas, 1)}</td>
          <td class="num medido">${prob(e.prob_aprobar_todo)}</td>
          <td>${e.materias_peligro[0] ? html`${e.materias_peligro[0].curso}<span class="sub">${chipCategoria(e.materias_peligro[0].categoria)} <span class="medido">${prob(e.materias_peligro[0].prob)}</span></span>` : ""}</td></tr>`)}</tbody>
      </table>` : html`<p class="ayuda">Ningún estudiante coincide con los filtros.</p>`);
  };
  pintar();

  const guardarFiltro = (ev) => {
    const t = ev.target;
    if (!t.name) return;
    ctx.guardarParams({ [t.name]: t.type === "checkbox" ? (t.checked ? "1" : "") : t.value });
    pintar();
  };
  $('[data-form="filtros"]', raiz).addEventListener("input", guardarFiltro);
  $('[data-form="filtros"]', raiz).addEventListener("submit", (ev) => ev.preventDefault());

  raiz.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-orden]");
    if (b) {
      const clave = b.dataset.orden;
      const dir = siguienteOrden(ctx.param("ord", "prob"), ctx.param("dir", "asc"), clave, "asc");
      ctx.guardarParams({ ord: clave, dir });
      pintar();
      $(`[data-foco="th-${clave}"]`, raiz)?.focus();
      return;
    }
    const acc = ev.target.closest("[data-accion]")?.dataset.accion;
    if (acc === "limpiar") {
      ctx.guardarParams({ cat: "", curso: "", doc: "", q: "", inter: "" });
      ctx.refrescar();
    } else if (acc === "exportar") {
      const filas = ultimas.map((f) => [f.estudiante, f.cedula, f.curso, f.nrc, f.grupo, f.docente, csvNum(f.acumulado), f.necesita_pct_restante === null ? "" : csvNum(f.necesita_pct_restante, 1), csvNum(f.proyeccion), csvNum(f.prob_aprobar, 3), f.categoria, csvNum(f.puntos_interciclo), f.alerta_interciclo ? "sí" : "no"]);
      descargar("estudiantes-en-peligro.csv", construirCsv(["estudiante", "cedula", "curso", "nrc", "grupo", "docente", "acumulado", "necesita_pct_restante", "proyeccion", "prob_aprobar", "categoria", "puntos_interciclo_de_45", "alerta_interciclo"], filas));
    }
  });
}
