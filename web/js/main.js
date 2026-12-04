// Arranque, estado y enrutador por hash (#/pestaña?param=valor).
import { $, html, poner } from "./dom.js";
import { cargarPeriodos, guardarPref, leerPref, modo } from "./almacen.js";
import { escenarios, parametrosPorDefecto, proyectar, resumenCursos, resumenEstudiantes, resumenGlobal } from "./proyeccion.js";
import { bloqueError, cabecera, esqueletoVista } from "./vistas/comunes.js";
import * as cargar from "./vistas/cargar.js";
import * as panorama from "./vistas/panorama.js";
import * as cursos from "./vistas/cursos.js";
import * as peligro from "./vistas/peligro.js";
import * as estudiante from "./vistas/estudiante.js";
import * as modelo from "./vistas/modelo.js";

const NOMBRE_APP = "Rendimiento Ingeniería Ambiental";
const VISTAS = {
  cargar: { titulo: "Cargar", vista: cargar },
  panorama: { titulo: "Panorama", vista: panorama },
  cursos: { titulo: "Cursos", vista: cursos },
  peligro: { titulo: "En peligro", vista: peligro },
  estudiante: { titulo: "Estudiante", vista: estudiante },
  modelo: { titulo: "Modelo", vista: modelo },
};

function fusionarPar(guardado) {
  const base = parametrosPorDefecto();
  if (!guardado || typeof guardado !== "object") return base;
  return {
    ...base, ...guardado,
    k: { ...base.k, ...(guardado.k ?? {}) },
    sigma_fija: { ...base.sigma_fija, ...(guardado.sigma_fija ?? {}) },
  };
}

const estado = {
  periodos: [],
  periodoId: "",
  par: fusionarPar(leerPref("par")),
  cargando: true,
};

const raiz = $("#vista");
let memo = { clave: "", valor: null };

// ---------------------------------------------------------------- hash
function leerHash() {
  const h = location.hash.replace(/^#\/?/, "");
  const [ruta, q = ""] = h.split("?");
  return { ruta: VISTAS[ruta] ? ruta : "", sp: new URLSearchParams(q) };
}

function construirHash(ruta, params) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== "" && v !== null && v !== undefined) sp.set(k, v);
  const s = sp.toString();
  return `#/${ruta}${s ? "?" + s : ""}`;
}

function rutaActual() {
  const { ruta } = leerHash();
  return ruta || (estado.periodos.length ? "panorama" : "cargar");
}

// ---------------------------------------------------------------- contexto
const dlg = $("#dlg-confirmar");

const ctx = {
  estado,
  periodo: () => estado.periodos.find((p) => p.id === estado.periodoId) ?? null,
  param: (k, d = "") => leerHash().sp.get(k) ?? d,
  ir(ruta, params = {}, { replace = false } = {}) {
    const h = construirHash(ruta, { ...params, p: estado.periodoId });
    if (h === location.hash) { render(); return; }
    if (replace) { history.replaceState(null, "", h); render(); } else location.hash = h;
  },
  // Cambia el hash sin volver a montar la vista (filtros, orden, búsqueda).
  guardarParams(obj) {
    const { sp } = leerHash();
    const params = Object.fromEntries(sp.entries());
    Object.assign(params, obj, { p: estado.periodoId });
    history.replaceState(null, "", construirHash(rutaActual(), params));
  },
  refrescar: () => render(),
  actualizarCabecera: () => pintarCabecera(),
  datos() {
    const p = ctx.periodo();
    if (!p) return null;
    const clave = `${p.id}|${p.guardado}|${p.registros.length}|${JSON.stringify(estado.par)}`;
    if (memo.clave === clave) return memo.valor;
    const proy = proyectar(p.registros, estado.par);
    memo = {
      clave,
      valor: { proy, g: resumenGlobal(proy), rc: resumenCursos(proy), re: resumenEstudiantes(proy), esc: escenarios(proy, estado.par.umbral) },
    };
    return memo.valor;
  },
  guardarPar(par) {
    estado.par = par;
    guardarPref("par", par);
    const u = $("#umbral");
    if (document.activeElement !== u) u.value = par.umbral;
  },
  async recargarPeriodos(preferido) {
    estado.periodos = await cargarPeriodos();
    elegirPeriodo(preferido);
    pintarCabecera();
  },
  confirmar(titulo, texto, boton = "Confirmar") {
    return new Promise((resolver) => {
      $("#dlg-titulo").textContent = titulo;
      $("#dlg-texto").textContent = texto;
      $("#dlg-ok").textContent = boton;
      dlg.returnValue = "";
      dlg.addEventListener("close", () => resolver(dlg.returnValue === "ok"), { once: true });
      dlg.showModal();
    });
  },
};

function elegirPeriodo(preferido) {
  const ids = estado.periodos.map((p) => p.id);
  const pedido = preferido ?? leerHash().sp.get("p") ?? leerPref("periodo") ?? "";
  if (ids.includes(pedido)) estado.periodoId = pedido;
  else if (!ids.includes(estado.periodoId)) estado.periodoId = (estado.periodos.find((p) => p.tipo === "actual") ?? estado.periodos[0])?.id ?? "";
  if (estado.periodoId) guardarPref("periodo", estado.periodoId);
}

// ---------------------------------------------------------------- cabecera
function pintarCabecera() {
  const ruta = rutaActual();
  document.querySelectorAll(".tabs a").forEach((a) => {
    if (a.dataset.ruta === ruta) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  const sel = $("#sel-periodo");
  if (!estado.periodos.length) {
    sel.innerHTML = '<option value="">Sin periodos</option>';
    sel.disabled = true;
  } else {
    sel.disabled = false;
    poner(sel, html`${estado.periodos.map((p) => html`<option value="${p.id}"${p.id === estado.periodoId ? " selected" : ""}>${p.id}${p.tipo === "historico" ? " (histórico)" : ""}</option>`)}`);
  }
  const u = $("#umbral");
  if (document.activeElement !== u) u.value = estado.par.umbral;
  const aviso = $("#aviso-almacen");
  aviso.hidden = modo.persistente;
  if (!modo.persistente) aviso.textContent = "Este navegador no permite guardar datos de forma permanente. Lo que cargues se pierde al cerrar la pestaña; exporta un respaldo en Cargar.";
}

// ---------------------------------------------------------------- render
function render() {
  const ruta = rutaActual();
  const def = VISTAS[ruta];
  pintarCabecera();
  document.title = `${def.titulo}, ${NOMBRE_APP}`;
  const cont = document.createElement("div");
  cont.className = `vista vista--${ruta}`;
  raiz.replaceChildren(cont);
  if (estado.cargando) {
    poner(cont, html`${cabecera(def.titulo)}${esqueletoVista()}`);
    return;
  }
  try {
    def.vista.montar(cont, ctx);
  } catch (e) {
    console.error(e);
    poner(cont, html`${cabecera(def.titulo)}${bloqueError("No se pudo mostrar esta vista", e?.message ?? String(e))}`);
    cont.querySelector('[data-accion="reintentar"]').addEventListener("click", () => render());
  }
}

let rutaPrevia = "";
function alCambiarHash() {
  const { sp } = leerHash();
  const p = sp.get("p");
  if (p && p !== estado.periodoId && estado.periodos.some((x) => x.id === p)) { estado.periodoId = p; guardarPref("periodo", p); }
  const ruta = rutaActual();
  render();
  if (ruta !== rutaPrevia) { window.scrollTo(0, 0); raiz.focus({ preventScroll: true }); }
  rutaPrevia = ruta;
}

// ---------------------------------------------------------------- controles de la barra
$("#sel-periodo").addEventListener("change", (ev) => {
  estado.periodoId = ev.target.value;
  guardarPref("periodo", estado.periodoId);
  ctx.ir(rutaActual(), {});
});

const umbralEl = $("#umbral");
const umbralErr = $("#umbral-error");
let temporizador = 0;
umbralEl.addEventListener("input", () => {
  clearTimeout(temporizador);
  const v = Number(umbralEl.value.replace(",", "."));
  const ok = umbralEl.value.trim() !== "" && Number.isFinite(v) && v >= 0 && v <= 100;
  umbralEl.toggleAttribute("aria-invalid", !ok);
  if (!ok) umbralEl.setAttribute("aria-invalid", "true");
  umbralErr.hidden = ok;
  if (!ok) return;
  temporizador = setTimeout(() => {
    if (v === estado.par.umbral) return;
    ctx.guardarPar({ ...estado.par, umbral: v, fuente: estado.par.fuente });
    render();
  }, 250);
});
umbralEl.addEventListener("blur", () => { if (!umbralEl.hasAttribute("aria-invalid")) umbralEl.value = estado.par.umbral; });

window.addEventListener("hashchange", alCambiarHash);

// ---------------------------------------------------------------- arranque
async function iniciar() {
  pintarCabecera();
  render();
  try {
    estado.periodos = await cargarPeriodos();
  } catch (e) {
    console.error(e);
    estado.periodos = [];
  }
  estado.cargando = false;
  elegirPeriodo();
  if (!leerHash().ruta) history.replaceState(null, "", construirHash(estado.periodos.length ? "panorama" : "cargar", { p: estado.periodoId }));
  rutaPrevia = rutaActual();
  render();
}

iniciar();

// Ayuda para pruebas automáticas: nada de datos, solo el estado de carga.
window.__app = { listo: () => !estado.cargando };
