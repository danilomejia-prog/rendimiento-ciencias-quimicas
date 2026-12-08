// Cupos: proyección de la oferta de cupos y paralelos para el próximo ciclo, con la malla y los parámetros editables.
import { html, poner, $, $$ } from "../dom.js";
import { construirCsv, csvNum, descargar, n } from "../formato.js";
import { guardarCupos, leerCupos } from "../almacen.js";
import { sugerirMalla } from "../cupos.js";
import { aplicarMallaPdf, calcularCupos, cfgPorDefecto, crearMallaCsv, leerMallaCsv, normalizarCfg } from "../cuposcfg.js";
import { carreraDePrograma, nombreCarrera } from "../carreras.js";
import { leerMallaPdf } from "../lectores/malla.js";
import { bloqueSinNotas, bloqueVacio, cabecera, cifra, opciones } from "./comunes.js";

// Se recuerda entre vistas para que la sección no se cierre al repintar.
let configAbierta = null; // null: se abre sola mientras no haya malla cargada

const firmado = (v, dec = 1) => (v > 0 ? `+${n(v, dec)}` : v < 0 ? `−${n(-v, dec)}` : n(0, dec));
const unaLinea = (s) => String(s).replace(/\s+/g, " ").trim();

function paralelos(hoy, prox) {
  if (prox === null || prox === undefined) return html`<span class="tenue">no aplica</span>`;
  const d = prox - hoy;
  const chip = d > 0 ? html` <span class="chip chip--sube">+${n(d, 0)}<span class="visually-hidden"> paralelos más</span></span>`
    : d < 0 ? html` <span class="chip chip--baja">−${n(-d, 0)}<span class="visually-hidden"> paralelos menos</span></span>` : "";
  return html`<span class="medido">${n(hoy, 0)} → ${n(prox, 0)}</span>${chip}`;
}

export function montar(raiz, ctx) {
  const d = ctx.datos();
  const p = ctx.periodo();
  const titulo = "Cupos para el próximo ciclo";
  const sinDatos = "Carga las notas de un periodo y aquí verás cuántos estudiantes pedirá cada materia el próximo ciclo y cuántos paralelos harían falta.";
  if (!p || !d) { poner(raiz, html`${cabecera(titulo)}${bloqueSinNotas(sinDatos)}`); return; }
  if (!d.proy.length) { poner(raiz, html`${cabecera(titulo)}${bloqueVacio("Este periodo no tiene cursos con notas", "Cupos parte de las probabilidades de aprobar de cada estudiante. Carga las notas de un periodo calificable.")}`); return; }

  const slug = ctx.estado.carrera;
  const registrosTodos = ctx.estado.periodos.flatMap((x) => x.registros);
  let cfg = normalizarCfg(leerCupos(slug));
  let calc = null;
  let ultimas = [];

  const hayActual = ctx.estado.periodos.find((x) => x.tipo === "actual");
  const aviso = p.tipo === "historico"
    ? (hayActual
      ? html`<p class="aviso-carrera" role="status">El periodo base es histórico: sus notas ya están cerradas. Para proyectar el próximo ciclo elige el periodo ${hayActual.id} en la barra superior.</p>`
      : html`<p class="aviso-carrera" role="status">No hay un periodo actual guardado. La proyección parte del periodo histórico, con las notas ya cerradas, así que no tiene incertidumbre.</p>`)
    : "";

  poner(raiz, html`
    <header class="vista__cab"><h1>${titulo}</h1>
      <p class="lead">Cuántos estudiantes pedirá cada materia el próximo ciclo y cuántos paralelos harían falta, a partir de quién se espera que apruebe hoy.</p>
      <p class="ayuda">Periodo base: <span class="medido">${p.id}</span>${p.tipo === "historico" ? " (histórico)" : ""}. Se cambia en la barra superior.</p></header>
    ${aviso}
    <dl class="cifras cifras--cuatro cifras--arriba" aria-label="Cifras de cupos" data-region="cifras"></dl>

    <section class="panel" aria-labelledby="h-malla">
      <h2 id="h-malla">Malla y nivelación</h2>
      <p class="ayuda">La malla del PDF de NOVA (estructura curricular con prerrequisitos) da los niveles y los prerrequisitos de cada materia.</p>
      <div class="campo campo--ancho"><label for="malla-pdf">Cargar malla con prerrequisitos (PDF de NOVA)</label><input id="malla-pdf" type="file" accept=".pdf,application/pdf"></div>
      <div data-region="malla-conflicto"></div>
      <p class="mensaje" role="status" aria-live="polite" data-msg="malla-pdf"></p>
      <div data-region="malla-resumen"></div>
      <div class="campo campo--corto"><label for="c-admision">Promovidos de nivelación a 1er nivel</label><input id="c-admision" class="medido" data-cfg="admision" type="number" inputmode="numeric" min="0" step="1" value="${cfg.admision || ""}" placeholder="0" autocomplete="off" aria-describedby="ayuda-admision"><p class="campo__ayuda" id="ayuda-admision" data-region="ayuda-admision"></p></div>
    </section>

    <section class="seccion" aria-labelledby="h-dem">
      <h2 id="h-dem">Demanda por materia</h2>
      <p class="ayuda">Agrupada por nivel de la malla. Cupo por asignatura = posibles repitentes + estudiantes que continúan + promovidos de nivelación (solo en primer nivel). Los subtotales por nivel suman cupos, no estudiantes: quien cursa cinco materias ocupa cinco cupos.</p>
      <div class="acciones"><button class="btn" type="button" data-accion="exportar">Exportar CSV</button></div>
      <div class="tabla-marco" tabindex="0" role="region" aria-label="Demanda por materia, se desplaza horizontalmente"><div data-tabla="cupos"></div></div>
    </section>

    <section class="seccion" aria-labelledby="h-sup">
      <h2 id="h-sup">Qué supone el cálculo</h2>
      <ul class="pasos">
        <li>Cupo por asignatura = posibles repitentes + estudiantes que continúan (aprobarían todos los prerrequisitos que cursan hoy) + promovidos de nivelación en primer nivel.</li>
        <li>Todas las materias se ofertan cada ciclo.</li>
        <li>Un prerrequisito que el estudiante no cursa hoy se da por aprobado solo si ya cursa materias de ese nivel o de uno superior.</li>
        <li>La capacidad por defecto es la sección más grande que hoy dicta la carrera.</li>
        <li>Se usan las probabilidades de aprobar actuales. Con pocas notas registradas, por ejemplo solo el Aprovechamiento I, la proyección es más incierta.</li>
      </ul>
    </section>

    <details class="plegable" id="cfg-cupos"${configAbierta ? " open" : ""}>
      <summary><span class="plegable__titulo">Más parámetros</span> <span class="tenue" data-region="resumen-cfg"></span></summary>
      <div class="plegable__cuerpo">
        <details class="plegable plegable--interno">
          <summary><span class="plegable__titulo">Editar prerrequisitos a mano o con CSV</span> <span class="tenue">opcional</span></summary>
        <section class="seccion" aria-labelledby="h-pre">
          <h4 id="h-pre">Prerrequisitos</h4>
          <p class="ayuda">Cada par dice qué materia hay que aprobar antes de otra. Quien cursa hoy el prerrequisito y se espera que lo apruebe cuenta como demanda de la siguiente.</p>
          <ul class="pares" data-region="pares"></ul>
          <form class="barra-filtros" data-form="par-nuevo" novalidate>
            <div class="campo campo--ancho"><label for="par-de">Prerrequisito</label><select id="par-de" name="de" data-region="sel-de"></select></div>
            <div class="campo campo--ancho"><label for="par-a">Materia siguiente</label><select id="par-a" name="a" data-region="sel-a"></select></div>
            <div class="campo campo--accion"><button class="btn btn--primary" type="submit">Añadir</button></div>
          </form>
          <div class="acciones">
            <button class="btn" type="button" data-accion="sugerencias">Usar sugerencias</button>
            <button class="btn" type="button" data-accion="importar-malla">Importar CSV</button>
            <input class="input-oculto" id="malla-csv" type="file" accept=".csv,text/csv,text/plain" tabindex="-1" aria-label="Archivo CSV de la malla">
            <button class="btn" type="button" data-accion="exportar-malla">Exportar CSV de la malla</button>
          </div>
          <p class="mensaje" role="status" aria-live="polite" data-msg="malla"></p>
          <details class="plegable plegable--interno">
            <summary><span class="plegable__titulo">Añadir una materia que aún no está en los datos</span></summary>
            <form class="barra-filtros" data-form="extra" novalidate>
              <div class="campo"><label for="ex-id">Código</label><input id="ex-id" name="id" type="text" autocomplete="off" placeholder="Por ejemplo, ABCD-00001"></div>
              <div class="campo campo--ancho"><label for="ex-nombre">Nombre</label><input id="ex-nombre" name="nombre" type="text" autocomplete="off"></div>
              <div class="campo campo--accion"><button class="btn" type="submit">Crear materia</button></div>
            </form>
            <p class="mensaje" role="status" aria-live="polite" data-msg="extra"></p>
          </details>
        </section>

        <section class="seccion" aria-labelledby="h-pn">
          <h4 id="h-pn">Materias de primer nivel</h4>
          <p class="ayuda">Las materias de primer nivel reciben a los promovidos de nivelación y no se marcan sin prerrequisito. Con la malla en PDF se marcan solas.</p>
          <fieldset class="grupo-checks"><legend>Materias de primer nivel</legend><div class="checks-materias" data-region="checks"></div></fieldset>
        </section>
        </details>

        <section class="seccion" aria-labelledby="h-cap">
          <h3 id="h-cap">Capacidad y continuidad</h3>
          <div class="form-modelo">
            <div class="campo"><label for="c-cap-t">Capacidad de teoría</label><input id="c-cap-t" class="medido" data-cfg="cap-teoria" type="number" inputmode="numeric" min="1" step="1" autocomplete="off"><p class="campo__ayuda">Estudiantes por paralelo. Vacío usa el observado.</p></div>
            <div class="campo"><label for="c-cap-p">Capacidad de práctica</label><input id="c-cap-p" class="medido" data-cfg="cap-practica" type="number" inputmode="numeric" min="1" step="1" autocomplete="off"><p class="campo__ayuda">Estudiantes por paralelo de práctica. Vacío usa el observado.</p></div>
            <div class="campo"><label for="c-tr">Reinscripción de repitentes (%)</label><input id="c-tr" class="medido" data-cfg="tasa-rep" type="number" inputmode="decimal" min="0" max="100" step="1" value="${n(cfg.tasa_repitentes * 100, 0, false)}" autocomplete="off"><p class="campo__ayuda">De quienes pierden, cuántos se vuelven a matricular.</p></div>
            <div class="campo"><label for="c-tp">Continuidad de promovidos (%)</label><input id="c-tp" class="medido" data-cfg="tasa-pro" type="number" inputmode="decimal" min="0" max="100" step="1" value="${n(cfg.tasa_promovidos * 100, 0, false)}" autocomplete="off"><p class="campo__ayuda">De quienes aprueban, cuántos siguen con la materia que viene.</p></div>
          </div>
        </section>

        <details class="plegable plegable--interno">
          <summary><span class="plegable__titulo">Ajustes por materia</span> <span class="tenue">opcional</span></summary>
          <p class="ayuda">Los nuevos de una materia sustituyen a los promovidos de nivelación. La capacidad de una materia sustituye a la general.</p>
          <div class="tabla-marco" tabindex="0" role="region" aria-label="Ajustes por materia, se desplaza horizontalmente"><div data-region="por-materia"></div></div>
        </details>

        <div class="acciones">
          <button class="btn btn--peligro" type="button" data-accion="restablecer">Restablecer malla y parámetros</button>
        </div>
        <p class="mensaje" role="status" aria-live="polite" data-msg="guardado">Los cambios se guardan en este navegador, por carrera, y entran en el respaldo de Cargar.</p>
      </div>
    </details>
  `);

  // ------------------------------------------------------------ pintores
  const nombre = (id) => calc.nombre.get(id) ?? id;
  const msg = (cual, texto, error = false) => {
    const el = $(`[data-msg="${cual}"]`, raiz);
    el.textContent = texto;
    el.classList.toggle("es-error", error);
  };
  const guardar = () => {
    if (!guardarCupos(slug, cfg)) msg("guardado", "Este navegador no permitió guardar la configuración: se perderá al cerrar la pestaña.", true);
  };

  function pintarCifras() {
    const r = calc.resumen;
    const e = calc.estudiantes;
    const difT = r.paralelos_teoria - r.paralelos_teoria_actuales;
    const difP = r.paralelos_practica - r.paralelos_practica_actuales;
    const sinPre = r.sin_prerrequisito;
    const niveles = calc.porNivel.filter((g) => g.nivel !== null).length;
    poner($('[data-region="cifras"]', raiz), html`
      ${cifra("Estudiantes el próximo ciclo", n(e.esperados, 0), calc.conMalla
        ? `Cada uno cuenta una vez: ${n(e.continuan, 0)} siguen de ${n(e.actuales, 0)} actuales${e.actuales > e.actuales_con_notas ? ` (${n(e.actuales_con_notas, 0)} con notas y ${n(e.actuales - e.actuales_con_notas, 0)} solo en prácticas o titulación)` : ""}, más ${n(e.nivelacion, 0)} de nivelación. ${n(e.egresan_o_salen, 0)} egresarían. Intervalo de 90 %: ${n(e.min, 0)} a ${n(e.max, 0)}.`
        : `Sin la malla solo cuenta a quienes repetirían alguna materia, más ${n(e.nivelacion, 0)} de nivelación. Carga la malla para incluir a quienes avanzan.`)}
      ${cifra("Cupos en asignaturas", n(r.demanda_esperada, 0), `Suma de las asignaturas: cada estudiante ocupa un cupo por materia${e.materias_por_estudiante ? `, unas ${n(e.materias_por_estudiante, 1)} en promedio` : ""}. Repitentes ${n(r.repitentes_esperados, 0)}, continúan ${n(r.promovidos_esperados, 0)}, nivelación ${n(r.nuevos, 0)}. Hoy ${n(r.matriculados_actuales, 0)}.`)}
      ${cifra("Paralelos de teoría", n(r.paralelos_teoria, 0), `Hoy ${n(r.paralelos_teoria_actuales, 0)} (${firmado(difT, 0)}). Práctica: ${n(r.paralelos_practica, 0)}, hoy ${n(r.paralelos_practica_actuales, 0)} (${firmado(difP, 0)}).`)}
      ${cfg.malla_info
        ? cifra("Malla", "Cargada", `${n(cfg.malla_info.materias, 0)} materias, ${n(niveles, 0)} niveles`)
        : cifra("Sin prerrequisito definido", n(sinPre, 0), sinPre
          ? html`Su demanda solo cuenta repitentes y nuevos. <button class="btn btn--chico" type="button" data-accion="abrir-config">Cargar la malla en PDF</button>`
          : "Todas las materias tienen prerrequisito o son de primer nivel.")}
    `);
    $('[data-region="resumen-cfg"]', raiz).textContent = `${n(cfg.malla.length, 0)} ${cfg.malla.length === 1 ? "prerrequisito" : "prerrequisitos"}, ${n(cfg.primer_nivel.length, 0)} de primer nivel`;
  }

  function pintarTabla() {
    ultimas = calc.porNivel.flatMap((g) => g.filas);
    const r = calc.resumen;
    const flecha = (hoy, prox) => `${n(hoy, 0)} → ${n(prox, 0)}`;
    const nota = (f) => html`${f.primer_nivel ? html`<span class="sub">Primer nivel</span>` : ""}${f.prerrequisitos.length ? html`<span class="sub">Requiere: ${f.prerrequisitos.map((x) => x.curso).join(", ")}</span>` : ""}${f.origen_promovidos === "nivel" ? html`<span class="sub">Sin prerrequisitos en la malla: recibe a quienes cursan el nivel anterior.</span>` : ""}${f.sin_calificacion ? html`<span class="sub">Sin notas con pesos: se asume que sus estudiantes aprueban.</span>` : ""}${f.sin_prerrequisito ? html`<span class="sub"><span class="chip">sin prerrequisito</span></span>` : ""}`;
    poner($('[data-tabla="cupos"]', raiz), html`
      <table class="tabla tabla--cupos">
        <caption class="visually-hidden">Cupo esperado y paralelos por asignatura para el próximo ciclo, agrupados por nivel</caption>
        <thead><tr>
          <th scope="col">Asignatura</th>
          <th scope="col" class="num">Matriculados hoy</th>
          <th scope="col" class="num">Posibles repitentes</th>
          <th scope="col" class="num">Continúan (promovidos)</th>
          <th scope="col" class="num">Nivelación</th>
          <th scope="col" class="num">Cupo esperado<span class="sub">rango de 90 %</span></th>
          <th scope="col" class="num">Variación</th>
          <th scope="col">Paralelos teoría<span class="sub">hoy y próximo</span></th>
          <th scope="col">Paralelos práctica<span class="sub">hoy y próximo</span></th>
        </tr></thead>
        ${calc.porNivel.map((g) => html`<tbody>
          <tr class="fila-grupo">
            <th scope="rowgroup" class="td-materia">${g.nivel === null ? "Fuera de la malla" : `Nivel ${g.nivel}`}<span class="sub">${n(g.materias, 0)} ${g.materias === 1 ? "asignatura" : "asignaturas"}</span></th>
            <td class="num medido">${n(g.matriculados_actuales, 0)}</td>
            <td class="num medido">${n(g.repitentes_esperados, 1)}</td>
            <td class="num medido">${n(g.promovidos_esperados, 1)}</td>
            <td class="num medido">${n(g.nuevos, 0)}</td>
            <td class="num medido">${n(g.demanda_esperada, 1)}</td>
            <td class="num medido">${firmado(g.demanda_esperada - g.matriculados_actuales)}</td>
            <td class="td-par medido">${flecha(g.paralelos_teoria_actuales, g.paralelos_teoria)}</td>
            <td class="td-par medido">${flecha(g.paralelos_practica_actuales, g.paralelos_practica)}</td>
          </tr>
          ${g.filas.map((f) => html`<tr>
            <th scope="row" class="td-materia">${f.curso}${nota(f)}</th>
            <td class="num medido">${n(f.matriculados_actuales, 0)}</td>
            <td class="num medido">${n(f.repitentes_esperados, 1)}</td>
            <td class="num medido">${n(f.promovidos_esperados, 1)}</td>
            <td class="num medido">${n(f.nuevos, 0)}</td>
            <td class="num medido">${n(f.demanda_esperada, 1)} (${n(f.demanda_min, 0)} a ${n(f.demanda_max, 0)})</td>
            <td class="num medido">${firmado(f.variacion)}</td>
            <td class="td-par">${paralelos(f.paralelos_teoria_actuales, f.paralelos_teoria)}${f.capacidad_teoria === null ? "" : html`<span class="sub">capacidad ${n(f.capacidad_teoria, 0)}</span>`}</td>
            <td class="td-par">${f.paralelos_practica_actuales || f.paralelos_practica ? paralelos(f.paralelos_practica_actuales, f.paralelos_practica) : html`<span class="tenue">no aplica</span>`}${f.capacidad_practica ? html`<span class="sub">capacidad ${n(f.capacidad_practica, 0)}</span>` : ""}</td></tr>`)}
        </tbody>`)}
        <tfoot><tr>
          <th scope="row">Total</th>
          <td class="num medido">${n(r.matriculados_actuales, 0)}</td>
          <td class="num medido">${n(r.repitentes_esperados, 1)}</td>
          <td class="num medido">${n(r.promovidos_esperados, 1)}</td>
          <td class="num medido">${n(r.nuevos, 0)}</td>
          <td class="num medido">${n(r.demanda_esperada, 1)}</td>
          <td class="num medido">${firmado(r.demanda_esperada - r.matriculados_actuales)}</td>
          <td class="td-par"><span class="medido">${flecha(r.paralelos_teoria_actuales, r.paralelos_teoria)}</span></td>
          <td class="td-par"><span class="medido">${flecha(r.paralelos_practica_actuales, r.paralelos_practica)}</span></td></tr></tfoot>
      </table>`);
  }

  // Resumen de la malla cargada y ayuda de nivelación.
  function pintarMalla() {
    const mi = cfg.malla_info;
    const niv = Object.values(cfg.niveles);
    const nNiv = new Set(niv).size;
    poner($('[data-region="malla-resumen"]', raiz), mi ? html`
      <p class="ayuda">Malla <span class="medido">${mi.malla}</span>: ${n(mi.materias, 0)} materias en ${n(nNiv, 0)} niveles y ${n(mi.pares, 0)} prerrequisitos. Cargada el <span class="medido">${mi.cargada}</span>.</p>
      ${mi.externos.length ? html`<p class="ayuda">Prerrequisitos fuera de la malla, se dan por cumplidos: ${mi.externos.join(", ")}.</p>` : ""}
      <div class="acciones"><button class="btn" type="button" data-accion="quitar-malla">Quitar malla</button></div>` : html`<p class="ayuda">Aún no hay una malla cargada.</p>`);
    $('[data-region="ayuda-admision"]', raiz).textContent = cfg.primer_nivel.length
      ? "Cada uno se suma al cupo de todas las materias de primer nivel."
      : "Cada uno se suma al cupo de todas las materias de primer nivel. Aún no se conocen: carga la malla en PDF.";
  }

  function pintarPares() {
    poner($('[data-region="pares"]', raiz), cfg.malla.length ? html`${cfg.malla.map((x, i) => html`<li class="par">
      <span class="par__texto">${nombre(x.de)} <span class="par__flecha" aria-hidden="true">→</span><span class="visually-hidden">es prerrequisito de</span> ${nombre(x.a)}</span>
      <button class="btn btn--chico" type="button" data-accion="quitar-par" data-i="${i}" aria-label="Quitar el par ${unaLinea(nombre(x.de))} a ${unaLinea(nombre(x.a))}">Quitar</button></li>`)}`
      : html`<li class="par par--vacio"><span class="tenue">Aún no hay prerrequisitos. Añade uno, usa las sugerencias o importa un CSV.</span></li>`);
  }

  function pintarSelectores() {
    const lista = calc.materias.map((m) => [m.curso_id, m.curso]);
    for (const [region, vacio] of [["sel-de", "Elige la materia"], ["sel-a", "Elige la materia"]]) {
      const sel = $(`[data-region="${region}"]`, raiz);
      const previo = sel.value;
      poner(sel, html`${opciones(lista, previo, vacio)}`);
    }
  }

  function pintarChecks() {
    const marcados = new Set(cfg.primer_nivel);
    poner($('[data-region="checks"]', raiz), html`${calc.materias.map((m) => html`<label class="check"><input type="checkbox" data-cfg="primer-nivel" value="${m.curso_id}"${marcados.has(m.curso_id) ? " checked" : ""}>${m.curso}</label>`)}`);
  }

  function pintarPorMateria() {
    const capT = cfg.capacidad_teoria ?? calc.observada.teoria;
    const capP = cfg.capacidad_practica ?? calc.observada.practica;
    const filas = [...calc.filas].sort((a, b) => a.curso.localeCompare(b.curso, "es"));
    poner($('[data-region="por-materia"]', raiz), html`<table class="tabla tabla--manual">
      <caption class="visually-hidden">Nuevos y capacidad por materia</caption>
      <thead><tr><th scope="col">Materia</th><th scope="col" class="num">Nuevos</th><th scope="col" class="num">Capacidad de teoría</th><th scope="col" class="num">Capacidad de práctica</th></tr></thead>
      <tbody>${filas.map((f) => {
        const cap = cfg.capacidad[f.curso_id] ?? {};
        const porDefecto = f.primer_nivel ? cfg.admision : 0;
        return html`<tr>
        <th scope="row">${f.curso}</th>
        <td class="num"><input class="entrada-nota medido" data-cfg="nuevos" data-id="${f.curso_id}" type="number" inputmode="numeric" min="0" step="1" value="${cfg.nuevos[f.curso_id] ?? ""}" placeholder="${n(porDefecto, 0)}" aria-label="Nuevos de ${unaLinea(f.curso)}" autocomplete="off"></td>
        <td class="num"><input class="entrada-nota medido" data-cfg="cap-t" data-id="${f.curso_id}" type="number" inputmode="numeric" min="1" step="1" value="${cap.teoria ?? ""}" placeholder="${capT ?? ""}" aria-label="Capacidad de teoría de ${unaLinea(f.curso)}" autocomplete="off"></td>
        <td class="num">${f.paralelos_practica_actuales || cap.practica ? html`<input class="entrada-nota medido" data-cfg="cap-p" data-id="${f.curso_id}" type="number" inputmode="numeric" min="1" step="1" value="${cap.practica ?? ""}" placeholder="${capP ?? ""}" aria-label="Capacidad de práctica de ${unaLinea(f.curso)}" autocomplete="off">` : html`<span class="tenue">no aplica</span>`}</td></tr>`;
      })}</tbody></table>`);
  }

  function placeholdersCapacidad() {
    $("#c-cap-t", raiz).value = cfg.capacidad_teoria ?? "";
    $("#c-cap-t", raiz).placeholder = calc.observada.teoria ? `${calc.observada.teoria} observada` : "sin dato";
    $("#c-cap-p", raiz).value = cfg.capacidad_practica ?? "";
    $("#c-cap-p", raiz).placeholder = calc.observada.practica ? `${calc.observada.practica} observada` : "sin dato";
  }

  function recalcular() {
    calc = calcularCupos({ proy: d.proy, registros: p.registros, registrosTodos, cfg });
  }
  function pintarResultados() {
    recalcular();
    pintarCifras();
    pintarTabla();
    pintarMalla();
  }
  function pintarTodo() {
    recalcular();
    pintarCifras();
    pintarTabla();
    pintarMalla();
    pintarPares();
    pintarSelectores();
    pintarChecks();
    pintarPorMateria();
    placeholdersCapacidad();
  }
  pintarTodo();

  // ------------------------------------------------------------ entradas numéricas
  // Devuelve { ok, valor }: vacío es válido (valor null); fuera de rango marca el campo.
  const leerNumero = (el, { min = 0, max = Infinity, entero = false } = {}) => {
    const t = el.value.trim();
    if (t === "") { el.removeAttribute("aria-invalid"); return { ok: true, valor: null }; }
    const v = Number(t.replace(",", "."));
    const ok = Number.isFinite(v) && v >= min && v <= max;
    if (ok) el.removeAttribute("aria-invalid"); else el.setAttribute("aria-invalid", "true");
    return { ok, valor: ok ? (entero ? Math.round(v) : v) : null };
  };

  raiz.addEventListener("input", (ev) => {
    const t = ev.target;
    const campo = t.dataset?.cfg;
    if (!campo || campo === "primer-nivel") return;
    const id = t.dataset.id;
    let estructural = false;
    if (campo === "admision") {
      const r = leerNumero(t, { entero: true });
      if (!r.ok) return;
      cfg.admision = r.valor ?? 0;
      estructural = true;
    } else if (campo === "cap-teoria" || campo === "cap-practica") {
      const r = leerNumero(t, { min: 1, entero: true });
      if (!r.ok) return;
      cfg[campo === "cap-teoria" ? "capacidad_teoria" : "capacidad_practica"] = r.valor;
      estructural = true;
    } else if (campo === "tasa-rep" || campo === "tasa-pro") {
      const r = leerNumero(t, { min: 0, max: 100 });
      if (!r.ok) return;
      cfg[campo === "tasa-rep" ? "tasa_repitentes" : "tasa_promovidos"] = (r.valor ?? 100) / 100;
    } else if (campo === "nuevos") {
      const r = leerNumero(t, { entero: true });
      if (!r.ok) return;
      if (r.valor === null) delete cfg.nuevos[id]; else cfg.nuevos[id] = r.valor;
    } else if (campo === "cap-t" || campo === "cap-p") {
      const r = leerNumero(t, { min: 1, entero: true });
      if (!r.ok) return;
      const c = { teoria: null, practica: null, ...(cfg.capacidad[id] ?? {}) };
      c[campo === "cap-t" ? "teoria" : "practica"] = r.valor;
      if (c.teoria === null && c.practica === null) delete cfg.capacidad[id]; else cfg.capacidad[id] = c;
    } else return;
    guardar();
    pintarResultados();
    // Los marcadores de la tabla por materia dependen de la admisión y de la capacidad general.
    if (estructural) pintarPorMateria();
  });

  raiz.addEventListener("change", (ev) => {
    const t = ev.target;
    if (t.dataset?.cfg === "primer-nivel") {
      const s = new Set(cfg.primer_nivel);
      if (t.checked) s.add(t.value); else s.delete(t.value);
      cfg.primer_nivel = [...s];
      guardar();
      pintarResultados();
      pintarPorMateria();
    } else if (t.id === "malla-pdf" && t.files?.[0]) {
      importarMallaPdf(t.files[0]).finally(() => { t.value = ""; });
    } else if (t.id === "malla-csv" && t.files?.[0]) {
      importarMalla(t.files[0]).finally(() => { t.value = ""; });
    }
  });

  raiz.addEventListener("toggle", (ev) => { if (ev.target.id === "cfg-cupos") configAbierta = ev.target.open; }, true);

  // ------------------------------------------------------------ malla
  const nuevoPar = (de, a) => {
    if (!de || !a) return "Elige las dos materias.";
    if (de === a) return "Una materia no puede ser prerrequisito de sí misma.";
    if (cfg.malla.some((x) => x.de === de && x.a === a)) return "Ese par ya está en la lista.";
    cfg.malla.push({ de, a });
    return "";
  };

  $('[data-form="par-nuevo"]', raiz).addEventListener("submit", (ev) => {
    ev.preventDefault();
    const de = $("#par-de", raiz).value;
    const a = $("#par-a", raiz).value;
    const error = nuevoPar(de, a);
    if (error) { msg("malla", error, true); return; }
    guardar();
    pintarResultados();
    pintarPares();
    pintarPorMateria();
    msg("malla", `Añadido: ${unaLinea(nombre(de))} es prerrequisito de ${unaLinea(nombre(a))}.`);
    $("#par-de", raiz).focus();
  });

  $('[data-form="extra"]', raiz).addEventListener("submit", (ev) => {
    ev.preventDefault();
    const id = $("#ex-id", raiz).value.trim();
    const nom = $("#ex-nombre", raiz).value.trim();
    if (!id || !nom) { msg("extra", "Escribe el código y el nombre.", true); return; }
    if (calc.materias.some((m) => m.curso_id.toLowerCase() === id.toLowerCase())) { msg("extra", "Ya existe una materia con ese código.", true); return; }
    cfg.extras.push({ curso_id: id, curso: nom });
    guardar();
    recalcular();
    pintarSelectores();
    pintarChecks();
    pintarPares();
    pintarPorMateria();
    ev.target.reset();
    msg("extra", `Creada ${unaLinea(nom)}. Ya la puedes elegir como materia siguiente o de primer nivel.`);
  });

  async function importarMalla(archivo) {
    try {
      const r = leerMallaCsv(await archivo.text(), calc.materias);
      let nuevos = 0;
      for (const x of r.pares) if (!nuevoPar(x.de, x.a)) nuevos++;
      guardar();
      pintarResultados();
      pintarPares();
      pintarPorMateria();
      const extra = r.errores.length ? ` No se pudieron leer ${n(r.errores.length, 0)} líneas. ${r.errores.slice(0, 2).join(" ")}` : "";
      msg("malla", `Importados ${n(nuevos, 0)} pares nuevos.${extra}`, r.errores.length > 0 && nuevos === 0);
    } catch (e) {
      msg("malla", e?.message ?? String(e), true);
    }
  }

  // PDF de la malla: lee, avisa si es de otra carrera y, si no, la aplica y repinta todo.
  let pendiente = null;
  const conflicto = $('[data-region="malla-conflicto"]', raiz);
  function aplicarMalla(res) {
    cfg = aplicarMallaPdf(cfg, res);
    pendiente = null;
    poner(conflicto, html``);
    guardar();
    pintarTodo();
  }
  async function importarMallaPdf(archivo) {
    poner(conflicto, html``);
    pendiente = null;
    msg("malla-pdf", "Leyendo la malla…");
    try {
      const res = await leerMallaPdf(await archivo.arrayBuffer());
      const de = carreraDePrograma(res.programa);
      const avisos = res.avisos.length ? ` Avisos: ${res.avisos.slice(0, 5).join(" ")}` : "";
      if (de && de !== slug) {
        pendiente = res;
        msg("malla-pdf", `Esta malla es de ${nombreCarrera(de)} y la carrera activa es ${nombreCarrera(slug)}. No se aplicó.${avisos}`, true);
        poner(conflicto, html`<div class="acciones"><button class="btn" type="button" data-accion="malla-igualmente">Usar esta malla igualmente</button></div>`);
        return;
      }
      aplicarMalla(res);
      msg("malla-pdf", `Malla leída: ${n(res.materias.length, 0)} materias y ${n(res.pares.length, 0)} prerrequisitos.${avisos}`);
    } catch (e) {
      const m = e?.message ?? String(e);
      msg("malla-pdf", /Failed to fetch|dynamically imported|Importing a module script failed|NetworkError/i.test(m)
        ? "No se pudo cargar el lector de PDF (pdf.js desde cdnjs). Revisa tu conexión a internet e inténtalo de nuevo."
        : m, true);
    }
  }

  // ------------------------------------------------------------ clics
  raiz.addEventListener("click", async (ev) => {
    const acc = ev.target.closest("[data-accion]")?.dataset.accion;
    if (acc === "exportar") {
      const filas = ultimas.map((f) => [f.nivel ?? "", f.curso, f.curso_id, f.prerrequisitos.map((x) => x.curso).join(" + "), f.primer_nivel ? "sí" : "no", f.sin_prerrequisito ? "sí" : "no",
        csvNum(f.matriculados_actuales, 0), csvNum(f.repitentes_esperados, 1), csvNum(f.promovidos_esperados, 1), csvNum(f.nuevos, 0), csvNum(f.demanda_esperada, 1), csvNum(f.demanda_min, 0), csvNum(f.demanda_max, 0), csvNum(f.variacion, 1),
        csvNum(f.capacidad_teoria, 0), csvNum(f.capacidad_practica, 0), csvNum(f.paralelos_teoria_actuales, 0), csvNum(f.paralelos_teoria, 0), csvNum(f.paralelos_practica_actuales, 0), csvNum(f.paralelos_practica, 0)]);
      descargar(`cupos-${slug}-${String(p.id).replace(/[^\w-]+/g, "_")}.csv`, construirCsv(["nivel", "materia", "curso_id", "prerrequisitos", "primer_nivel", "sin_prerrequisito", "matriculados_hoy", "repitentes_esperados", "promovidos_esperados", "nuevos", "demanda_esperada", "demanda_min_90", "demanda_max_90", "variacion", "capacidad_teoria", "capacidad_practica", "paralelos_teoria_hoy", "paralelos_teoria_proximo", "paralelos_practica_hoy", "paralelos_practica_proximo"], filas));
    } else if (acc === "malla-igualmente") {
      if (!pendiente) return;
      aplicarMalla(pendiente);
      msg("malla-pdf", "Malla aplicada, aunque es de otra carrera.");
    } else if (acc === "quitar-malla") {
      cfg.malla = [];
      cfg.niveles = {};
      cfg.malla_info = null;
      guardar();
      pintarTodo();
      msg("malla-pdf", "Malla quitada. Se conservan la nivelación, las capacidades y los demás ajustes.");
    } else if (acc === "abrir-config") {
      $("#cfg-cupos", raiz).open = true;
      $("#malla-pdf", raiz).scrollIntoView({ block: "center" });
      $("#malla-pdf", raiz).focus({ preventScroll: true });
    } else if (acc === "quitar-par") {
      const i = Number(ev.target.closest("[data-i]").dataset.i);
      const [x] = cfg.malla.splice(i, 1);
      guardar();
      pintarResultados();
      pintarPares();
      pintarPorMateria();
      msg("malla", x ? `Quitado: ${unaLinea(nombre(x.de))} a ${unaLinea(nombre(x.a))}.` : "");
      ($$('[data-accion="quitar-par"]', raiz)[Math.min(i, cfg.malla.length - 1)] ?? $("#par-de", raiz)).focus();
    } else if (acc === "sugerencias") {
      let nuevos = 0;
      for (const s of sugerirMalla(calc.materias)) if (!nuevoPar(s.de, s.a)) nuevos++;
      guardar();
      pintarResultados();
      pintarPares();
      pintarPorMateria();
      msg("malla", nuevos ? `Se añadieron ${n(nuevos, 0)} pares sugeridos por el nombre, por ejemplo Física I antes de Física II. Quita los que no correspondan.` : "No hay sugerencias nuevas.");
    } else if (acc === "importar-malla") {
      $("#malla-csv", raiz).click();
    } else if (acc === "exportar-malla") {
      if (!cfg.malla.length) { msg("malla", "No hay prerrequisitos que exportar.", true); return; }
      descargar(`malla-${slug}.csv`, crearMallaCsv(cfg.malla));
      msg("malla", "Malla exportada como prerrequisito;siguiente, con el código de cada materia.");
    } else if (acc === "restablecer") {
      if (!(await ctx.confirmar("Restablecer Cupos", "Se borrarán la malla, el primer nivel, los promovidos de nivelación y los ajustes de esta carrera. No se puede deshacer, salvo que tengas un respaldo.", "Restablecer"))) return;
      cfg = cfgPorDefecto();
      guardar();
      ctx.refrescar();
    }
  });
}
