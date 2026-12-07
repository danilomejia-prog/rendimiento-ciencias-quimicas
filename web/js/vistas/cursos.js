// Cursos: la lectura de riesgo por estudiante (firma de la herramienta) y la distribución de aprobados.
import { html, ordenar, poner, $ } from "../dom.js";
import { n, pct, prob } from "../formato.js";
import { barraLectura, barrasAprobados, celdaInterciclo, chipCategoria, ejeLectura, leyendaLectura, montarGrafico } from "../graficos.js";
import { bloqueSinNotas, bloqueVacio, cabecera, cifra, enlace, opciones, siguienteOrden, thOrden } from "./comunes.js";
import { NOMBRE } from "../proyeccion.js";
import { leerCupos } from "../almacen.js";
import { calcularCupos, normalizarCfg } from "../cuposcfg.js";

const CLAVES = {
  prob: (f) => f.prob_aprobar,
  acum: (f) => f.acumulado,
  nombre: (f) => f.estudiante,
};

export function montar(raiz, ctx) {
  const d = ctx.datos();
  if (!d || !d.rc.length) {
    poner(raiz, html`${cabecera("Cursos")}${!d ? bloqueSinNotas("Carga un PDF o CSV del sistema académico para ver la lectura de riesgo de cada estudiante.") : bloqueVacio("Aún no hay cursos con notas", "Carga un PDF o CSV del sistema académico para ver la lectura de riesgo de cada estudiante.")}`);
    return;
  }
  const { rc, proy } = d;
  const par = ctx.estado.par;
  const umbral = par.umbral;
  const lista = [...rc].sort((a, b) => a.curso.localeCompare(b.curso, "es") || String(a.grupo).localeCompare(String(b.grupo), "es"));
  let nrc = ctx.param("nrc", "");
  let curso = lista.find((c) => c.nrc === nrc);
  if (!curso) { curso = lista[0]; nrc = curso.nrc; }
  const filasCurso = proy.filter((f) => f.nrc === nrc && f.categoria !== undefined);
  const conNotas = filasCurso.filter((f) => f.categoria !== "Sin notas");
  const comp = curso.componentes_registrados.map((c) => NOMBRE[c]).join(", ") || "ninguno";

  const cfgCupos = normalizarCfg(leerCupos(ctx.estado.carrera));
  const proximo = calcularCupos({ proy, registros: ctx.periodo().registros, registrosTodos: ctx.estado.periodos.flatMap((x) => x.registros), cfg: cfgCupos }).resumen;
  const sinMalla = !cfgCupos.malla.length && !cfgCupos.admision;

  poner(raiz, html`
    ${cabecera("Cursos", "Cada fila es un estudiante: lo que lleva, hasta dónde puede llegar y qué tan probable es que apruebe.")}
    <p class="ayuda">Próximo ciclo: <span class="medido">${n(proximo.demanda_esperada, 0)}</span> matrículas esperadas en total${sinMalla ? ", solo de repitentes hasta que definas la malla" : ""}. <a href="${enlace("cupos")}">Ver cupos</a></p>
    <div class="barra-filtros">
      <div class="campo campo--ancho">
        <label for="sel-curso">Curso</label>
        <select id="sel-curso" name="curso">${opciones(lista.map((c) => [c.nrc, `${c.nrc} ${c.curso} (${c.grupo}) ${c.docente}`]), nrc)}</select>
        <p class="campo__ayuda"></p>
      </div>
    </div>

    <dl class="cifras" aria-label="Cifras del curso">
      ${cifra("Estudiantes", n(curso.n, 0))}
      ${cifra("Aprobados esperados", `${n(curso.aprobados_esperados, 1)}`, `Intervalo de 90 %: ${n(curso.aprobados_min_90, 0)} a ${n(curso.aprobados_max_90, 0)}`, true)}
      ${cifra("Tasa esperada", pct(curso.tasa_aprobacion_esperada))}
      ${cifra("En peligro", n(curso.en_peligro, 0))}
      ${cifra("Promedio actual", n(curso.promedio_actual, 1), `Registrado: ${comp}`)}
    </dl>

    <section class="seccion" aria-labelledby="h-lectura">
      <h2 id="h-lectura">Lectura de riesgo</h2>
      ${leyendaLectura()}
      <div class="tabla-marco" tabindex="0" role="region" aria-label="Lectura de riesgo por estudiante, se desplaza horizontalmente"><div data-tabla="lectura"></div></div>
    </section>

    <section class="panel" aria-labelledby="h-pb">
      <h2 id="h-pb">Cuántos aprobarían</h2>
      <p class="ayuda">Lo más probable son <span class="medido">${n(modaPB(curso.distribucion), 0)}</span> aprobados. El intervalo de 90 % va de <span class="medido">${n(curso.aprobados_min_90, 0)}</span> a <span class="medido">${n(curso.aprobados_max_90, 0)}</span>, resaltado en azul.</p>
      <div data-grafico="pb"></div>
    </section>
  `);

  $("#sel-curso", raiz).addEventListener("change", (ev) => ctx.ir("cursos", { nrc: ev.target.value }));
  montarGrafico($('[data-grafico="pb"]', raiz), (w) => barrasAprobados(w, curso.distribucion, curso.aprobados_min_90, curso.aprobados_max_90));

  const pintar = () => {
    const orden = ctx.param("ord", "prob");
    const dir = ctx.param("dir", "asc");
    const filas = ordenar(filasCurso, CLAVES[orden] ?? CLAVES.prob, dir);
    poner($('[data-tabla="lectura"]', raiz), html`
      <table class="tabla tabla--firma">
        <caption class="visually-hidden">Estudiantes del curso con su lectura de riesgo</caption>
        <colgroup><col class="c-nombre"><col class="c-acum"><col class="c-lectura"><col class="c-cat"><col class="c-prob"><col class="c-inter"></colgroup>
        <thead><tr>
          ${thOrden("Estudiante", "nombre", orden, dir)}
          ${thOrden("Acumulado", "acum", orden, dir, "num")}
          <th scope="col" class="th-lectura"><span class="visually-hidden">Lectura de 0 a 100</span>${ejeLectura(umbral)}</th>
          <th scope="col">Categoría</th>
          ${thOrden("Probabilidad", "prob", orden, dir, "num")}
          <th scope="col" class="num">Interciclo</th>
        </tr></thead>
        <tbody>${filas.map((f) => html`<tr>
          <th scope="row" class="td-nombre"><a href="${enlace("estudiante", "id=" + f.cedula)}">${f.estudiante}</a><span class="sub medido">${f.cedula}</span></th>
          <td class="num medido td-acum">${f.categoria === "Sin notas" ? "sin notas" : n(f.acumulado, 1)}${f.categoria === "Sin notas" ? "" : html`<span class="sub">de ${n(f.peso_evaluado, 0)}</span>`}</td>
          <td class="td-lectura">${barraLectura(f, umbral)}</td>
          <td>${chipCategoria(f.categoria)}</td>
          <td class="num medido td-prob">${f.categoria === "Sin notas" ? "sin dato" : prob(f.prob_aprobar)}</td>
          <td class="num td-inter">${celdaInterciclo(f, par)}</td></tr>`)}</tbody>
      </table>`);
  };
  pintar();
  raiz.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-orden]");
    if (!b) return;
    const clave = b.dataset.orden;
    const dir = siguienteOrden(ctx.param("ord", "prob"), ctx.param("dir", "asc"), clave, "asc");
    ctx.guardarParams({ ord: clave, dir });
    pintar();
    $(`[data-foco="th-${clave}"]`, raiz)?.focus();
  });
}

function modaPB(dist) {
  let k = 0;
  dist.forEach((p, i) => { if (p > dist[k]) k = i; });
  return k;
}
