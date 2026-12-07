// Modelo: parámetros editables, calibración con histórico y explicación en lenguaje simple.
import { html, poner, $, $$ } from "../dom.js";
import { n, pct } from "../formato.js";
import { chipCategoria } from "../graficos.js";
import { cabecera } from "./comunes.js";
import { calibrar, parametrosPorDefecto } from "../proyeccion.js";

const CAMPOS = [
  { id: "umbral", ruta: ["umbral"], etiqueta: "Umbral de aprobación", ayuda: "Nota mínima sobre 100 para aprobar.", min: 0, max: 100, paso: 1 },
  { id: "k-aprov", ruta: ["k", "aprov"], etiqueta: "Peso del rendimiento previo en aprovechamientos (k)", ayuda: "0 es el promedio del curso, 1 repite lo que ya hizo.", min: 0, max: 1, paso: 0.05 },
  { id: "k-examen", ruta: ["k", "examen"], etiqueta: "Peso del rendimiento previo en exámenes (k)", ayuda: "Igual que el anterior, para el examen.", min: 0, max: 1, paso: 0.05 },
  { id: "rho", ruta: ["rho"], etiqueta: "Correlación entre notas pendientes (rho)", ayuda: "Qué tanto suben o bajan juntas las notas que faltan.", min: 0, max: 1, paso: 0.05 },
  { id: "sigma_min", ruta: ["sigma_min"], etiqueta: "Incertidumbre mínima por nota (puntos sobre 100)", ayuda: "Piso de la desviación estimada.", min: 0, max: 50, paso: 1 },
  { id: "sigma_max", ruta: ["sigma_max"], etiqueta: "Incertidumbre máxima por nota (puntos sobre 100)", ayuda: "Techo de la desviación estimada.", min: 0, max: 50, paso: 1 },
  { id: "corte_bajo", ruta: ["corte_bajo"], etiqueta: "Corte de bajo riesgo", ayuda: "Probabilidad desde la cual el riesgo es bajo.", min: 0, max: 1, paso: 0.05 },
  { id: "corte_moderado", ruta: ["corte_moderado"], etiqueta: "Corte de riesgo moderado", ayuda: "Desde esta probabilidad el riesgo es moderado.", min: 0, max: 1, paso: 0.05 },
  { id: "corte_alto", ruta: ["corte_alto"], etiqueta: "Corte de riesgo alto", ayuda: "Por debajo de esta probabilidad el caso es crítico.", min: 0, max: 1, paso: 0.05 },
  { id: "umbral_interciclo", ruta: ["umbral_interciclo"], etiqueta: "Puntos al interciclo que activan la alerta (de 45)", ayuda: "Con esta cantidad de puntos o menos hay alerta.", min: 0, max: 45, paso: 0.5 },
];

const leer = (par, ruta) => ruta.reduce((o, k) => o?.[k], par);
function escribir(par, ruta, v) {
  let o = par;
  ruta.slice(0, -1).forEach((k) => { o = o[k]; });
  o[ruta[ruta.length - 1]] = v;
}

function validar(par) {
  const e = {};
  if (par.sigma_min > par.sigma_max) e.sigma_min = "La incertidumbre mínima no puede superar a la máxima.";
  if (!(par.corte_bajo > par.corte_moderado)) e.corte_bajo = "El corte de bajo riesgo debe ser mayor que el moderado.";
  if (!(par.corte_moderado > par.corte_alto)) e.corte_moderado = "El corte moderado debe ser mayor que el de riesgo alto.";
  return e;
}

export function montar(raiz, ctx) {
  const par = ctx.estado.par;
  const historicos = ctx.estado.periodos.filter((p) => p.tipo === "historico");
  const regsHist = historicos.flatMap((p) => p.registros);

  poner(raiz, html`
    ${cabecera("Modelo", "Ajusta los supuestos de la proyección o calíbralos con semestres ya cerrados.")}
    <div class="rejilla-modelo">
      <section aria-labelledby="h-par">
        <h2 id="h-par">Parámetros</h2>
        <form class="form-modelo" data-form="par" novalidate>
          <div class="campo campo--ancho-total">
            <label class="check" for="m-regla"><input id="m-regla" name="regla_interciclo" type="checkbox"${par.regla_interciclo === false ? "" : " checked"} aria-describedby="m-regla-a">Aplicar la regla del interciclo</label>
            <p class="campo__ayuda" id="m-regla-a">Sube a Riesgo alto, como mínimo, a quien llega al interciclo con pocos puntos.</p>
          </div>
          ${CAMPOS.map((c) => html`<div class="campo">
            <label for="m-${c.id}">${c.etiqueta}</label>
            <input id="m-${c.id}" name="${c.id}" type="number" inputmode="decimal" min="${c.min}" max="${c.max}" step="${c.paso}" value="${leer(par, c.ruta)}"${c.id === "umbral_interciclo" && par.regla_interciclo === false ? " disabled" : ""} aria-describedby="m-${c.id}-a" class="medido">
            <p class="campo__ayuda" id="m-${c.id}-a">${c.ayuda}</p>
          </div>`)}
        </form>
        <div class="acciones">
          <button class="btn" type="button" data-accion="restaurar">Restaurar valores por defecto</button>
        </div>
      </section>

      <section aria-labelledby="h-cal">
        <h2 id="h-cal">Calibrar con histórico</h2>
        <p class="ayuda">Usa los periodos guardados como histórico (semestres cerrados con las cuatro notas) para estimar k y la incertidumbre.</p>
        <div class="acciones">
          <button class="btn btn--primary" type="button" data-accion="calibrar"${historicos.length ? "" : ' aria-disabled="true" disabled'}>Calibrar con histórico</button>
        </div>
        <p class="ayuda" data-region="cal-ayuda">${historicos.length
          ? `${n(historicos.length, 0)} ${historicos.length === 1 ? "periodo histórico guardado" : "periodos históricos guardados"}, ${n(regsHist.length, 0)} registros.`
          : "No hay periodos históricos. En Cargar, guarda un semestre cerrado como histórico."}</p>
        <div class="lectura-modelo" role="status" aria-live="polite">
          <h3>Origen de los valores</h3>
          <p data-region="fuente">${par.fuente}</p>
          <table class="tabla tabla--chica">
            <caption class="visually-hidden">Valores aplicados por tipo de nota</caption>
            <thead><tr><th scope="col">Tipo</th><th scope="col" class="num">k</th><th scope="col" class="num">Incertidumbre fija</th></tr></thead>
            <tbody>
              <tr><th scope="row">Aprovechamientos</th><td class="num medido">${n(par.k.aprov, 2)}</td><td class="num medido">${par.sigma_fija.aprov === null ? "según el curso" : n(par.sigma_fija.aprov, 1)}</td></tr>
              <tr><th scope="row">Exámenes</th><td class="num medido">${n(par.k.examen, 2)}</td><td class="num medido">${par.sigma_fija.examen === null ? "según el curso" : n(par.sigma_fija.examen, 1)}</td></tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>

    <section class="seccion" aria-labelledby="h-como">
      <h2 id="h-como">Cómo se calcula</h2>
      <ol class="pasos">
        <li>En cada curso, una nota cuenta como registrada si la tiene al menos la mitad de los estudiantes. Las demás están pendientes.</li>
        <li>El acumulado suma los puntos de lo registrado. Una nota vacía vale cero, y se avisa.</li>
        <li>Cada nota pendiente se estima acercando al estudiante al promedio del curso: un aprovechamiento con sus aprovechamientos, un examen con sus exámenes. El valor k fija cuánto pesa su historial.</li>
        <li>La incertidumbre sale de cuánto varían las notas en el curso y de rho, que mide qué tanto las notas pendientes se mueven juntas.</li>
        <li>La probabilidad de aprobar es la parte de ese rango de posibles resultados que llega al umbral, sin pasar del máximo alcanzable.</li>
        <li>La categoría sale de esa probabilidad y de la regla del interciclo: si el estudiante tiene pocos puntos en las dos primeras notas, sube a Riesgo alto aunque su probabilidad parezca buena.</li>
        <li>Para un curso se suman las probabilidades de todos sus estudiantes: de ahí salen los aprobados esperados y el intervalo de 90 %.</li>
      </ol>
      <h3>Qué significa cada categoría</h3>
      <div class="tabla-marco" tabindex="0" role="region" aria-label="Categorías de riesgo, se desplaza horizontalmente">
        <table class="tabla tabla--categorias">
          <caption class="visually-hidden">Categorías de riesgo y su significado</caption>
          <thead><tr><th scope="col">Categoría</th><th scope="col">Cuándo se asigna</th></tr></thead>
          <tbody>
            <tr><th scope="row">${chipCategoria("Aprobado asegurado")}</th><td>Con lo registrado ya llegó al umbral de <span class="medido">${n(par.umbral, 0)}</span>.</td></tr>
            <tr><th scope="row">${chipCategoria("Bajo riesgo")}</th><td>Probabilidad de aprobar desde <span class="medido">${pct(par.corte_bajo * 100, 0)}</span>.</td></tr>
            <tr><th scope="row">${chipCategoria("Riesgo moderado")}</th><td>Probabilidad desde <span class="medido">${pct(par.corte_moderado * 100, 0)}</span> y menor que la de bajo riesgo.</td></tr>
            <tr><th scope="row">${chipCategoria("Riesgo alto")}</th><td>Probabilidad desde <span class="medido">${pct(par.corte_alto * 100, 0)}</span> y menor que la de riesgo moderado.${par.regla_interciclo === false ? "" : html` También quien tiene <span class="medido">${n(par.umbral_interciclo, 0)}</span> puntos o menos de 45 al interciclo, aunque su probabilidad sea mayor.`}</td></tr>
            <tr><th scope="row">${chipCategoria("Crítico")}</th><td>Probabilidad menor que <span class="medido">${pct(par.corte_alto * 100, 0)}</span>, pero todavía posible.</td></tr>
            <tr><th scope="row">${chipCategoria("Sin posibilidad")}</th><td>Ni con <span class="medido">100</span> en todo lo pendiente alcanza el umbral.</td></tr>
            <tr><th scope="row">${chipCategoria("Sin notas")}</th><td>El estudiante no tiene ninguna nota de lo registrado, así que no se proyecta.</td></tr>
          </tbody>
        </table>
      </div>
      <p class="ayuda">En peligro cuentan las categorías Sin posibilidad, Crítico y Riesgo alto.</p>
      <h3>Regla del interciclo</h3>
      <p>La facultad considera que quien suma <span class="medido">${n(par.umbral_interciclo, 0)}</span> puntos o menos de 45 al interciclo, entre el Aprovechamiento I (25) y el Examen Interciclo (20), tiene más riesgo de perder. ${par.regla_interciclo === false ? "Ahora la regla está desactivada: las categorías salen solo de la probabilidad." : "Con la regla activa, esa persona queda como mínimo en Riesgo alto, aunque el cálculo de probabilidad le dé mejor. Nunca baja a quien ya está en una categoría peor."} Solo se aplica mientras el curso está en esa etapa: con las dos notas registradas y sin el examen final.</p>
    </section>
  `);

  const form = $('[data-form="par"]', raiz);
  const mostrarError = (campo, msg) => {
    const inp = $(`#m-${campo.id}`, form);
    const ayuda = $(`#m-${campo.id}-a`, form);
    inp.toggleAttribute("aria-invalid", Boolean(msg));
    if (msg) inp.setAttribute("aria-invalid", "true");
    ayuda.textContent = msg || campo.ayuda;
    ayuda.classList.toggle("es-error", Boolean(msg));
  };
  const tocados = new Set();
  const revisar = (soloCampo) => {
    const nuevo = structuredClone(ctx.estado.par);
    const errores = {};
    nuevo.regla_interciclo = $("#m-regla", form).checked;
    $("#m-umbral_interciclo", form).disabled = !nuevo.regla_interciclo;
    for (const c of CAMPOS) {
      const inp = $(`#m-${c.id}`, form);
      if (inp.value.trim() === "") { errores[c.id] = "Escribe un número."; continue; }
      const v = Number(inp.value.replace(",", "."));
      if (!Number.isFinite(v)) errores[c.id] = "Escribe un número."; else if (v < c.min || v > c.max) errores[c.id] = `Debe estar entre ${n(c.min, 0, false)} y ${n(c.max, 0, false)}.`;
      else escribir(nuevo, c.ruta, v);
    }
    Object.assign(errores, validar(nuevo));
    for (const c of CAMPOS) if (tocados.has(c.id) || soloCampo === c.id) mostrarError(c, errores[c.id] ?? "");
    if (!Object.keys(errores).length) {
      nuevo.fuente = "valores ajustados a mano";
      ctx.guardarPar(nuevo);
      $('[data-region="fuente"]', raiz).textContent = nuevo.fuente;
    }
  };
  form.addEventListener("blur", (ev) => { if (ev.target.name) { tocados.add(ev.target.name); revisar(ev.target.name); } }, true);
  form.addEventListener("input", (ev) => { if (tocados.has(ev.target.name)) revisar(ev.target.name); else revisar(null); });
  form.addEventListener("submit", (ev) => ev.preventDefault());
  // El texto explicativo depende de la casilla: se vuelve a pintar y el foco vuelve a ella.
  $("#m-regla", form).addEventListener("change", () => {
    revisar(null);
    ctx.refrescar();
    document.querySelector("#m-regla")?.focus();
  });

  raiz.addEventListener("click", async (ev) => {
    const acc = ev.target.closest("[data-accion]")?.dataset.accion;
    if (acc === "restaurar") {
      ctx.guardarPar(parametrosPorDefecto());
      ctx.refrescar();
    } else if (acc === "calibrar") {
      const btn = ev.target.closest("button");
      btn.setAttribute("aria-busy", "true");
      await new Promise((r) => setTimeout(r, 30));
      const nuevo = calibrar(regsHist, ctx.estado.par);
      ctx.guardarPar(nuevo);
      ctx.refrescar();
    }
  });
}
