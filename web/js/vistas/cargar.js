// Cargar: lectura de PDF y CSV en el navegador, periodos guardados, registro manual y respaldos.
import { html, poner, $, $$, esc } from "../dom.js";
import { descargar, fechaHora, n } from "../formato.js";
import { bloqueVacio, cabecera } from "./comunes.js";
import { CARRERAS, carreraDePrograma, esSlug, nombreCarrera } from "../carreras.js";
import { leerArchivo } from "../lectores/index.js";
import { plantillaCsv } from "../lectores/csv.js";
import { COMP, claveRegistro, deduplicar, resumenCursosLectura } from "../lectores/normalizar.js";
import { borrarPeriodo, borrarTodo, crearRespaldo, fusionar, guardarCupos, guardarPeriodo, leerRespaldo, leerTodosCupos, modo } from "../almacen.js";
import { COMPONENTES, parametrosPorDefecto } from "../proyeccion.js";

// Estado que sobrevive a un cambio de pestaña.
const lecturas = []; // { nombre, estado: "leyendo" | "listo" | "error", res, error }
let tipoGuardar = "actual";
let manual = null; // { nrc, filas, cambios:Set, periodoId }

const etiquetaTipo = (t) => (t === "historico" ? "Histórico" : "Actual");

function mensajeError(e) {
  const m = e?.message ?? String(e);
  if (/Failed to fetch|dynamically imported|Importing a module script failed|NetworkError|load/i.test(m) && /pdf|fetch|import|module/i.test(m)) {
    return "No se pudo cargar el lector de PDF (pdf.js desde cdnjs). Revisa tu conexión a internet e inténtalo de nuevo. Los CSV se leen sin conexión.";
  }
  return m;
}

export function montar(raiz, ctx) {
  const activa = ctx.carrera();
  poner(raiz, html`
    ${cabecera("Cargar", `Notas de ${activa.nombre}. Los archivos se leen aquí, en tu navegador. Nada se envía a ningún servidor.`)}

    <section class="seccion" aria-labelledby="h-arch">
      <h2 id="h-arch">Archivos de NOVA</h2>
      <label class="drop" for="archivos" data-drop>
        <span class="drop__titulo">Suelta aquí los PDF o CSV</span>
        <span class="drop__texto">Calificaciones con pesos por grupo, o la plantilla simple.</span>
        <span class="btn drop__btn">Elegir archivos</span>
      </label>
      <input id="archivos" class="input-oculto" type="file" multiple accept=".pdf,.csv,.txt,application/pdf,text/csv" aria-describedby="drop-ayuda">
      <p class="ayuda" id="drop-ayuda">Puedes elegir varios a la vez. Lo ya guardado con la misma cédula, curso y periodo se reemplaza.</p>
      <div data-region="previa"></div>
    </section>

    <section class="seccion" aria-labelledby="h-per">
      <h2 id="h-per">Periodos guardados</h2>
      <p class="mensaje" role="status" aria-live="polite" data-msg="periodos"></p>
      <div data-region="ir"></div>
      <div data-region="periodos"></div>
    </section>

    <section class="seccion" aria-labelledby="h-man">
      <h2 id="h-man">Registro manual</h2>
      <p class="ayuda">Completa o corrige notas de un curso del periodo que está elegido arriba.</p>
      <div data-region="manual"></div>
    </section>

    <section class="seccion" aria-labelledby="h-resp">
      <h2 id="h-resp">Plantilla y respaldo</h2>
      <p class="ayuda">El respaldo es un archivo JSON con los periodos de todas las carreras y los parámetros del modelo. Guárdalo en un lugar privado: contiene cédulas y notas.</p>
      <div class="acciones">
        <button class="btn" type="button" data-accion="plantilla">Descargar plantilla CSV</button>
        <button class="btn" type="button" data-accion="exportar">Exportar respaldo</button>
        <label class="btn btn--archivo" for="importar">Importar respaldo</label>
        <input id="importar" class="input-oculto" type="file" accept=".json,application/json">
        <button class="btn" type="button" data-accion="borrar-carrera">Borrar notas de esta carrera</button>
        <button class="btn" type="button" data-accion="borrar-todo">Borrar todo</button>
      </div>
      <p class="mensaje" role="status" aria-live="polite" data-msg="respaldo"></p>
    </section>
  `);

  const msg = (cual, texto, error = false) => {
    const el = $(`[data-msg="${cual}"]`, raiz);
    el.textContent = texto;
    el.classList.toggle("es-error", error);
  };

  // ---------------------------------------------------------------- previa
  const pintarPrevia = () => {
    const reg = $('[data-region="previa"]', raiz);
    if (!lecturas.length) { reg.innerHTML = ""; return; }
    const listas = lecturas.filter((l) => l.estado === "listo");
    const todos = deduplicar(listas.flatMap((l) => l.res.registros));
    const avisos = listas.flatMap((l) => l.res.avisos.map((a) => `${l.nombre}: ${a}`));
    const periodos = [...new Set(todos.map((r) => r.periodo))];
    const cursos = resumenCursosLectura(todos);
    const leyendo = lecturas.some((l) => l.estado === "leyendo");
    const conteo = new Map(CARRERAS.map((c) => [c.slug, 0]));
    let sinPrograma = 0;
    for (const r of todos) { const c = carreraDePrograma(r.programa); if (c) conteo.set(c, conteo.get(c) + 1); else sinPrograma++; }
    const ajenas = CARRERAS.filter((c) => c.slug !== activa.slug && conteo.get(c.slug) > 0);
    const propias = conteo.get(activa.slug) + sinPrograma;
    const avisosCarrera = [
      ...ajenas.map((c) => (propias === 0 && ajenas.length === 1
        ? `Este archivo es de ${c.nombre}: se guardará en esa carrera.`
        : `Filas de ${c.nombre}: ${n(conteo.get(c.slug), 0)}. Se guardarán en esa carrera.`)),
      ...(sinPrograma ? [`Filas con un programa que no corresponde a ninguna carrera: ${n(sinPrograma, 0)}. Se asignan a ${activa.nombre}.`] : []),
    ];
    poner(reg, html`
      <h3>Vista previa</h3>
      <div class="tabla-marco" tabindex="0" role="region" aria-label="Archivos leídos, se desplaza horizontalmente">
        <table class="tabla">
          <caption class="visually-hidden">Archivos leídos</caption>
          <thead><tr><th scope="col">Archivo</th><th scope="col">Estado</th><th scope="col" class="num">Filas</th><th scope="col" class="num">Cursos</th><th scope="col" class="num">Calificables</th><th scope="col"><span class="visually-hidden">Acciones</span></th></tr></thead>
          <tbody>${lecturas.map((l, i) => html`<tr>
            <th scope="row">${l.nombre}</th>
            <td>${l.estado === "leyendo" ? html`<span class="esq esq--texto" aria-hidden="true"></span><span class="visually-hidden">Leyendo</span>` : l.estado === "error" ? html`<span class="chip chip--critico">No se pudo leer</span><span class="sub es-error">${l.error}</span>` : html`<span class="chip chip--asegurado">Leído</span>`}</td>
            <td class="num medido">${l.res ? n(l.res.info.filas, 0) : ""}</td>
            <td class="num medido">${l.res ? n(l.res.info.cursos, 0) : ""}</td>
            <td class="num medido">${l.res ? n(l.res.info.calificables, 0) : ""}</td>
            <td><button class="btn btn--chico" type="button" data-accion="quitar" data-i="${i}" aria-label="Quitar ${l.nombre} de la vista previa">Quitar</button></td></tr>`)}</tbody>
        </table>
      </div>
      ${avisos.length ? html`<details class="avisos" open><summary>${n(avisos.length, 0)} ${avisos.length === 1 ? "aviso" : "avisos"} de la lectura</summary><ul>${avisos.slice(0, 40).map((a) => html`<li>${a}</li>`)}</ul>${avisos.length > 40 ? html`<p class="ayuda">Hay ${n(avisos.length - 40, 0)} avisos más.</p>` : ""}</details>` : ""}
      ${todos.length ? html`
        <p class="resumen-previa">Total: <span class="medido">${n(todos.length, 0)}</span> filas, <span class="medido">${n(cursos.length, 0)}</span> cursos, <span class="medido">${n(cursos.filter((c) => c.calificable).length, 0)}</span> calificables. ${periodos.length === 1 ? html`Periodo <span class="medido">${periodos[0] || "sin nombre"}</span>.` : html`Periodos: ${periodos.join(", ")}.`}</p>
        <div class="por-carrera" role="status">
          <table class="tabla tabla--chica tabla--carreras">
            <caption class="visually-hidden">Filas leídas por carrera</caption>
            <thead><tr><th scope="col">Carrera</th><th scope="col" class="num">Filas</th><th scope="col">Se guardan en</th></tr></thead>
            <tbody>${CARRERAS.filter((c) => conteo.get(c.slug) > 0 || (c.slug === activa.slug && sinPrograma > 0)).map((c) => html`<tr>
              <th scope="row">${c.nombre}</th>
              <td class="num medido">${n(conteo.get(c.slug) + (c.slug === activa.slug ? sinPrograma : 0), 0)}</td>
              <td>${c.slug === activa.slug ? "La carrera activa" : "Esa carrera"}</td></tr>`)}</tbody>
          </table>
          ${avisosCarrera.map((a) => html`<p class="aviso-carrera">${a}</p>`)}
        </div>
        <details class="avisos"><summary>Ver los ${n(cursos.length, 0)} cursos</summary>
          <div class="tabla-marco" tabindex="0" role="region" aria-label="Cursos leídos, se desplaza horizontalmente"><table class="tabla tabla--chica">
            <caption class="visually-hidden">Cursos leídos</caption>
            <thead><tr><th scope="col">NRC</th><th scope="col">Curso</th><th scope="col">Grupo</th><th scope="col">Docente</th><th scope="col" class="num">Estudiantes</th><th scope="col">Calificable</th></tr></thead>
            <tbody>${cursos.map((c) => html`<tr><td class="medido">${c.nrc}</td><td>${c.curso}</td><td>${c.grupo}</td><td>${c.docente}</td><td class="num medido">${n(c.estudiantes, 0)}</td><td>${c.calificable ? "Sí" : "No"}</td></tr>`)}</tbody>
          </table></div></details>
        <form class="guardar" data-form="guardar" novalidate>
          <fieldset class="seg"><legend>Tipo de periodo</legend>
            <input type="radio" name="tipo" id="t-actual" value="actual"${tipoGuardar === "actual" ? " checked" : ""}><label for="t-actual">Periodo actual</label>
            <input type="radio" name="tipo" id="t-hist" value="historico"${tipoGuardar === "historico" ? " checked" : ""}><label for="t-hist">Histórico (semestre cerrado, para calibrar)</label>
          </fieldset>
          <button class="btn btn--primary" type="submit"${leyendo ? ' aria-disabled="true" disabled' : ""}>Guardar en este navegador</button>
        </form>
        <p class="mensaje" role="status" aria-live="polite" data-msg="guardar"></p>` : leyendo ? "" : html`<p class="ayuda">Ningún archivo produjo filas. Revisa que sea el PDF o CSV de calificaciones con pesos por grupo.</p>`}
    `);
  };

  const procesar = async (archivos) => {
    const nuevos = archivos.map((f) => ({ nombre: f.name, estado: "leyendo", file: f }));
    lecturas.push(...nuevos);
    pintarPrevia();
    for (const item of nuevos) {
      try {
        item.res = await leerArchivo(item.file);
        item.estado = "listo";
      } catch (e) {
        item.estado = "error";
        item.error = mensajeError(e);
      }
      delete item.file;
      pintarPrevia();
    }
  };

  const entrada = $("#archivos", raiz);
  entrada.addEventListener("change", () => { const fs = [...entrada.files]; entrada.value = ""; if (fs.length) procesar(fs); });
  const drop = $("[data-drop]", raiz);
  ["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (ev) => { ev.preventDefault(); drop.classList.add("is-sobre"); }));
  ["dragleave", "drop"].forEach((t) => drop.addEventListener(t, (ev) => { ev.preventDefault(); drop.classList.remove("is-sobre"); }));
  drop.addEventListener("drop", (ev) => { const fs = [...(ev.dataTransfer?.files ?? [])]; if (fs.length) procesar(fs); });

  // ------------------------------------------------------------- periodos
  const pintarPeriodos = () => {
    const reg = $('[data-region="periodos"]', raiz);
    const ps = ctx.estado.periodos;
    if (ctx.estado.cargando) { reg.innerHTML = '<div class="esq-tabla" aria-busy="true"><span class="esq esq--fila"></span><span class="esq esq--fila"></span></div>'; return; }
    if (!ps.length) {
      poner(reg, html`<div class="vacio vacio--tabla" role="status"><h3>Aún no hay notas de ${activa.nombre}</h3><p>Suelta un PDF o CSV arriba, revisa la vista previa y guárdalo para ver estadísticas y proyecciones.</p><button class="btn" type="button" data-accion="elegir">Elegir archivos</button></div>`);
      return;
    }
    poner(reg, html`${modo.persistente ? "" : html`<p class="mensaje es-error" role="alert">Este navegador no permite guardar de forma permanente (${modo.error}). Los datos se conservan solo mientras esta pestaña siga abierta. Exporta un respaldo antes de cerrarla.</p>`}
      <div class="tabla-marco" tabindex="0" role="region" aria-label="Periodos guardados de la carrera, se desplaza horizontalmente">
        <table class="tabla">
          <caption class="visually-hidden">Periodos guardados de ${activa.nombre} en este navegador</caption>
          <thead><tr><th scope="col">Periodo</th><th scope="col">Tipo</th><th scope="col" class="num">Registros</th><th scope="col" class="num">Cursos</th><th scope="col" class="num">Estudiantes</th><th scope="col">Guardado</th><th scope="col"><span class="visually-hidden">Acciones</span></th></tr></thead>
          <tbody>${ps.map((p) => html`<tr>
            <th scope="row">${p.id}${p.id === ctx.estado.periodoId ? html`<span class="sub">En uso</span>` : ""}</th>
            <td><select class="sel-chico" data-tipo="${p.id}" aria-label="Tipo del periodo ${p.id}"><option value="actual"${p.tipo === "actual" ? " selected" : ""}>Actual</option><option value="historico"${p.tipo === "historico" ? " selected" : ""}>Histórico</option></select></td>
            <td class="num medido">${n(p.registros.length, 0)}</td>
            <td class="num medido">${n(new Set(p.registros.map((r) => r.nrc)).size, 0)}</td>
            <td class="num medido">${n(new Set(p.registros.map((r) => r.cedula)).size, 0)}</td>
            <td class="medido">${fechaHora(p.guardado)}</td>
            <td><button class="btn btn--chico" type="button" data-accion="borrar" data-id="${p.id}" aria-label="Borrar el periodo ${p.id}">Borrar</button></td></tr>`)}</tbody>
        </table>
      </div>`);
  };

  // --------------------------------------------------------------- manual
  const pintarManual = () => {
    const reg = $('[data-region="manual"]', raiz);
    const p = ctx.periodo();
    if (!p) {
      poner(reg, html`<div class="vacio vacio--tabla"><h3>Primero guarda un periodo</h3><p>El registro manual edita los cursos de un periodo guardado. Carga un archivo o importa un respaldo.</p></div>`);
      return;
    }
    const cursos = [...new Map(p.registros.filter((r) => r.calificable).map((r) => [r.nrc, r])).values()].sort((a, b) => a.curso.localeCompare(b.curso, "es"));
    if (!cursos.length) {
      poner(reg, html`<p class="ayuda">El periodo elegido no tiene cursos calificables.</p>`);
      return;
    }
    if (!manual || manual.periodoId !== p.id || !cursos.some((c) => c.nrc === manual.nrc)) cargarManual(p, cursos[0].nrc);
    poner(reg, html`
      <div class="campo campo--ancho"><label for="m-curso">Curso</label>
        <select id="m-curso">${cursos.map((c) => html`<option value="${c.nrc}"${c.nrc === manual.nrc ? " selected" : ""}>${c.nrc} ${c.curso} (${c.grupo})</option>`)}</select></div>
      <div class="tabla-marco" tabindex="0" role="region" aria-label="Notas del curso, se desplaza horizontalmente"><div data-region="manual-tabla"></div></div>
      <form class="nuevo-est" data-form="nuevo" novalidate>
        <div class="campo"><label for="n-ced">Cédula</label><input id="n-ced" name="cedula" type="text" inputmode="numeric" autocomplete="off" aria-describedby="n-ayuda" class="medido"></div>
        <div class="campo campo--ancho"><label for="n-nom">Apellidos y nombres</label><input id="n-nom" name="estudiante" type="text" autocomplete="off" aria-describedby="n-ayuda"></div>
        <div class="campo campo--accion"><button class="btn" type="submit">Añadir estudiante</button></div>
        <p class="campo__ayuda" id="n-ayuda" role="status" aria-live="polite"></p>
      </form>
      <div class="acciones"><button class="btn" type="button" data-accion="guardar-manual">Guardar notas del curso</button></div>
      <p class="mensaje" role="status" aria-live="polite" data-msg="manual"></p>`);
    pintarTablaManual();
  };

  function cargarManual(p, nrc) {
    manual = {
      periodoId: p.id, nrc, cambios: new Set(),
      filas: p.registros.filter((r) => r.nrc === nrc).map((r) => ({ ...r })).sort((a, b) => a.estudiante.localeCompare(b.estudiante, "es")),
    };
  }

  const pintarTablaManual = () => {
    const reg = $('[data-region="manual-tabla"]', raiz);
    if (!reg) return;
    poner(reg, html`<table class="tabla tabla--manual">
      <caption class="visually-hidden">Notas sobre 100 por estudiante</caption>
      <thead><tr><th scope="col">Estudiante</th>${COMPONENTES.map((c) => html`<th scope="col" class="num">${c.nombre}</th>`)}</tr></thead>
      <tbody>${manual.filas.map((f, i) => html`<tr>
        <th scope="row">${f.estudiante}<span class="sub medido">${f.cedula}</span></th>
        ${COMPONENTES.map((c) => html`<td class="num"><input class="entrada-nota medido" type="number" min="0" max="100" step="0.01" inputmode="decimal" data-fila="${i}" data-comp="${c.key}" value="${f[c.key] ?? ""}" aria-label="${c.nombre} de ${f.estudiante}, sobre 100"></td>`)}</tr>`)}</tbody>
    </table>`);
  };

  // ------------------------------------------------------------- eventos
  raiz.addEventListener("change", async (ev) => {
    const t = ev.target;
    if (t.id === "m-curso") {
      const p = ctx.periodo();
      if (manual?.cambios.size && !(await ctx.confirmar("Descartar cambios", "Hay notas sin guardar en este curso. Si cambias de curso se pierden.", "Descartar"))) { t.value = manual.nrc; return; }
      cargarManual(p, t.value);
      pintarManual();
    } else if (t.dataset?.tipo) {
      const p = ctx.periodoCompleto(t.dataset.tipo);
      if (p) {
        await guardarPeriodo({ ...p, tipo: t.value });
        await ctx.recargarPeriodos();
        msg("periodos", `El periodo ${p.id} ahora es ${etiquetaTipo(t.value).toLowerCase()}, para todas las carreras.`);
      }
    } else if (t.id === "importar") {
      const f = t.files[0];
      t.value = "";
      if (f) await importar(f);
    } else if (t.name === "tipo") tipoGuardar = t.value;
  });

  raiz.addEventListener("input", (ev) => {
    const t = ev.target;
    if (!t.classList?.contains("entrada-nota")) return;
    const fila = manual.filas[Number(t.dataset.fila)];
    const v = t.value.trim() === "" ? null : Number(t.value);
    const ok = v === null || (Number.isFinite(v) && v >= 0 && v <= 100);
    if (ok) t.removeAttribute("aria-invalid"); else t.setAttribute("aria-invalid", "true");
    if (!ok) return;
    fila[t.dataset.comp] = v;
    manual.cambios.add(claveRegistro(fila));
  });

  raiz.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const form = ev.target;
    if (form.dataset.form === "guardar") {
      const listas = lecturas.filter((l) => l.estado === "listo");
      const todos = deduplicar(listas.flatMap((l) => l.res.registros));
      if (!todos.length) return;
      const porPeriodo = new Map();
      const porCarrera = new Map();
      for (const r0 of todos) {
        const carrera = carreraDePrograma(r0.programa) || activa.slug;
        const r = { ...r0, carrera };
        if (!porPeriodo.has(r.periodo)) porPeriodo.set(r.periodo, []);
        porPeriodo.get(r.periodo).push(r);
        porCarrera.set(carrera, (porCarrera.get(carrera) ?? 0) + 1);
      }
      let total = 0;
      let primero = null;
      try {
        for (const [id, regs] of porPeriodo) {
          const previo = ctx.periodoCompleto(id);
          const fusion = fusionar(previo?.registros ?? [], regs);
          await guardarPeriodo({ id, tipo: tipoGuardar, registros: fusion });
          total += regs.length;
          primero ??= id;
        }
      } catch (e) {
        msg("guardar", `No se pudo guardar: ${e.message ?? e}`, true);
        return;
      }
      lecturas.length = 0;
      await ctx.recargarPeriodos(tipoGuardar === "actual" ? primero : undefined);
      pintarPrevia();
      pintarPeriodos();
      pintarManual();
      const otras = [...porCarrera.entries()].filter(([c]) => c !== activa.slug);
      const aqui = porCarrera.get(activa.slug) ?? 0;
      msg("periodos", `Guardado: ${n(total, 0)} registros en ${n(porPeriodo.size, 0)} ${porPeriodo.size === 1 ? "periodo" : "periodos"}.${aqui ? " Ya puedes abrir el Panorama." : ""}`);
      poner($('[data-region="ir"]', raiz), otras.length ? html`<div class="acciones">${otras.map(([c, k]) => html`<a class="btn" href="#/${c}/panorama">Ir a ${nombreCarrera(c)}, ${n(k, 0)} registros</a>`)}</div>` : html``);
    } else if (form.dataset.form === "nuevo") {
      const ced = form.cedula.value.trim();
      const nom = form.estudiante.value.trim().replace(/\s+/g, " ").toUpperCase();
      const ayuda = $("#n-ayuda", form);
      let error = "";
      if (!/^\d{6,13}$/.test(ced)) error = "La cédula debe tener entre 6 y 13 dígitos.";
      else if (!nom) error = "Escribe apellidos y nombres.";
      else if (manual.filas.some((f) => f.cedula === ced)) error = "Esa cédula ya está en el curso.";
      form.cedula.toggleAttribute("aria-invalid", Boolean(error) && !/^\d{6,13}$/.test(ced));
      ayuda.textContent = error;
      ayuda.classList.toggle("es-error", Boolean(error));
      if (error) { (error.startsWith("Escribe") ? form.estudiante : form.cedula).focus(); return; }
      const base = manual.filas[0];
      const nuevo = { ...base, cedula: ced, estudiante: nom, codigo: "", AI: null, EI: null, AII: null, EF: null, nota_reportada: null, estado: "" };
      manual.filas.push(nuevo);
      manual.cambios.add(claveRegistro(nuevo));
      form.reset();
      pintarTablaManual();
      ayuda.textContent = `Añadido ${nom}. Escribe sus notas y guarda el curso.`;
      ayuda.classList.remove("es-error");
    }
  });

  raiz.addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-accion]");
    if (!b) return;
    const acc = b.dataset.accion;
    if (acc === "elegir") $("#archivos", raiz).click();
    else if (acc === "quitar") { lecturas.splice(Number(b.dataset.i), 1); pintarPrevia(); }
    else if (acc === "plantilla") descargar("plantilla-notas.csv", plantillaCsv());
    else if (acc === "exportar") {
      if (!ctx.estado.periodos.length) { msg("respaldo", "No hay periodos guardados que exportar.", true); return; }
      descargar(`respaldo-notas-${new Date().toISOString().slice(0, 10)}.json`, crearRespaldo(ctx.estado.periodos, ctx.estado.par, leerTodosCupos(CARRERAS.map((c) => c.slug))), "application/json");
      msg("respaldo", "Respaldo descargado. Contiene datos personales: guárdalo en un lugar privado.");
    } else if (acc === "borrar") {
      const id = b.dataset.id;
      if (!(await ctx.confirmar("Borrar periodo", `Se borrarán de este navegador las notas de ${activa.nombre} del periodo ${id}. Las de otras carreras no se tocan. No se puede deshacer, salvo que tengas un respaldo.`, "Borrar periodo"))) return;
      await quitarCarrera(id);
      if (manual?.periodoId === id) manual = null;
      await ctx.recargarPeriodos();
      pintarPeriodos();
      pintarManual();
      msg("periodos", `Periodo ${id} borrado en ${activa.nombre}.`);
    } else if (acc === "borrar-carrera") {
      if (!ctx.estado.periodos.length) { msg("respaldo", `No hay notas de ${activa.nombre} que borrar.`, true); return; }
      if (!(await ctx.confirmar("Borrar notas de esta carrera", `Se borrarán todas las notas de ${activa.nombre} guardadas en este navegador. Las otras carreras no se tocan. No se puede deshacer, salvo que tengas un respaldo.`, "Borrar notas"))) return;
      for (const p of ctx.estado.periodos) await quitarCarrera(p.id);
      manual = null;
      await ctx.recargarPeriodos();
      pintarPeriodos();
      pintarManual();
      msg("respaldo", `Se borraron las notas de ${activa.nombre}.`);
    } else if (acc === "borrar-todo") {
      if (!ctx.estado.todos.length) { msg("respaldo", "No hay nada que borrar.", true); return; }
      if (!(await ctx.confirmar("Borrar todo", "Se borrarán todos los periodos de todas las carreras guardados en este navegador. No se puede deshacer, salvo que tengas un respaldo.", "Borrar todo"))) return;
      await borrarTodo();
      manual = null;
      await ctx.recargarPeriodos();
      pintarPeriodos();
      pintarManual();
      msg("respaldo", "Se borraron todos los periodos.");
    } else if (acc === "guardar-manual") {
      const p = ctx.periodoCompleto();
      if (!manual?.cambios.size) { msg("manual", "No hay cambios que guardar.", true); return; }
      if ($$('[aria-invalid="true"].entrada-nota', raiz).length) { msg("manual", "Corrige las notas marcadas: deben estar entre 0 y 100.", true); return; }
      const cambiadas = manual.filas.filter((f) => manual.cambios.has(claveRegistro(f)));
      await guardarPeriodo({ ...p, registros: fusionar(p.registros, cambiadas) });
      const k = manual.cambios.size;
      manual.cambios.clear();
      await ctx.recargarPeriodos();
      pintarPeriodos();
      msg("manual", `Guardado: ${n(k, 0)} ${k === 1 ? "estudiante actualizado" : "estudiantes actualizados"}.`);
    }
  });

  // Quita de un periodo las notas de la carrera activa; si no queda nada, borra el periodo.
  async function quitarCarrera(id) {
    const full = ctx.periodoCompleto(id);
    if (!full) return;
    const resto = full.registros.filter((r) => r.carrera !== activa.slug);
    if (resto.length) await guardarPeriodo({ ...full, registros: resto }); else await borrarPeriodo(id);
  }

  async function importar(file) {
    try {
      const r = leerRespaldo(await file.text());
      const choque = r.periodos.filter((p) => ctx.estado.todos.some((x) => x.id === p.id)).length;
      const aviso = choque ? ` ${n(choque, 0)} de ellos se combinan con los que ya tienes con el mismo nombre: la misma cédula y curso se reemplaza.` : "";
      if (!(await ctx.confirmar("Importar respaldo", `Se importarán ${n(r.periodos.length, 0)} periodos de todas las carreras.${aviso} Los parámetros del modelo y la configuración de Cupos también se reemplazan.`, "Importar"))) return;
      for (const p of r.periodos) {
        const previo = ctx.periodoCompleto(p.id);
        await guardarPeriodo(previo ? { ...p, registros: fusionar(previo.registros, p.registros) } : p);
      }
      if (r.parametros) ctx.guardarPar({ ...parametrosPorDefecto(), ...r.parametros });
      for (const [slug, cfg] of Object.entries(r.cupos)) if (esSlug(slug)) guardarCupos(slug, cfg);
      await ctx.recargarPeriodos();
      pintarPeriodos();
      pintarManual();
      msg("respaldo", `Importados ${n(r.periodos.length, 0)} periodos.`);
    } catch (e) {
      msg("respaldo", e.message ?? String(e), true);
    }
  }

  pintarPrevia();
  pintarPeriodos();
  pintarManual();
}
