// Persistencia en el navegador. Los datos no salen de este equipo.
//   IndexedDB: registros por periodo, con tipo "actual" o "historico".
//   localStorage: parámetros del modelo y preferencias (siempre dentro de try/catch).
// Si IndexedDB no está disponible (navegación privada, políticas), se usa memoria de la pestaña.

import { claveRegistro, finalizar } from "./lectores/normalizar.js";
import { carreraDeRegistro } from "./carreras.js";

const BD = "rendimiento-ingenieria-ambiental";
const TABLA = "periodos";
const FORMATO = "rendimiento-ambiental";

export const modo = { persistente: true, error: "" };
const memoria = new Map();
let dbPromesa = null;

function abrir() {
  dbPromesa ??= new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("Este navegador no ofrece IndexedDB."));
    const rq = indexedDB.open(BD, 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore(TABLA, { keyPath: "id" });
    rq.onsuccess = () => resolve(rq.result);
    rq.onerror = () => reject(rq.error ?? new Error("No se pudo abrir IndexedDB."));
    rq.onblocked = () => reject(new Error("IndexedDB está bloqueado por otra pestaña."));
  });
  return dbPromesa;
}

function pedir(modoTx, fn) {
  return abrir().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(TABLA, modoTx);
    const out = fn(tx.objectStore(TABLA));
    tx.oncomplete = () => resolve(out?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

async function conFallback(accionBD, accionMem) {
  if (modo.persistente) {
    try {
      return await accionBD();
    } catch (e) {
      modo.persistente = false;
      modo.error = e?.message ?? String(e);
    }
  }
  return accionMem();
}

// Datos guardados antes de existir las carreras no traen el campo: se deriva del programa.
// Si el programa no dice nada, vienen de la versión de Ingeniería Ambiental.
export function asegurarCarrera(registros) {
  return registros.map((r) => {
    const c = carreraDeRegistro(r, "ambiental");
    return r.carrera === c ? r : { ...r, carrera: c };
  });
}

export async function cargarPeriodos() {
  const lista = await conFallback(() => pedir("readonly", (s) => s.getAll()), () => [...memoria.values()]);
  return lista.map((p) => ({ ...p, registros: asegurarCarrera(p.registros ?? []) })).sort((a, b) => String(b.id).localeCompare(String(a.id)));
}

export async function guardarPeriodo(p) {
  const copia = { ...p, guardado: new Date().toISOString() };
  await conFallback(() => pedir("readwrite", (s) => s.put(copia)), () => memoria.set(copia.id, copia));
  return copia;
}

export async function borrarPeriodo(id) {
  await conFallback(() => pedir("readwrite", (s) => s.delete(id)), () => memoria.delete(id));
}

export async function borrarTodo() {
  await conFallback(() => pedir("readwrite", (s) => s.clear()), () => memoria.clear());
}

// Combina registros nuevos con los existentes: la misma (periodo, nrc, cédula) se reemplaza.
export function fusionar(existentes, nuevos) {
  const m = new Map(existentes.map((r) => [claveRegistro(r), r]));
  for (const r of nuevos) m.set(claveRegistro(r), r);
  return [...m.values()];
}

// ---------------------------------------------------------------------------
// Respaldo
// ---------------------------------------------------------------------------

export function crearRespaldo(periodos, parametros, cupos = {}) {
  return JSON.stringify({
    formato: FORMATO,
    version: 1,
    exportado: new Date().toISOString(),
    periodos: periodos.map(({ id, tipo, guardado, registros }) => ({ id, tipo, guardado, registros })),
    parametros,
    cupos,
  });
}

export function leerRespaldo(texto) {
  let o;
  try { o = JSON.parse(texto); } catch { throw new Error("El archivo no es un JSON válido."); }
  if (!o || o.formato !== FORMATO || !Array.isArray(o.periodos)) throw new Error("El archivo no es una copia de respaldo de esta aplicación.");
  const periodos = o.periodos.map((p) => {
    if (!p || typeof p.id !== "string" || !Array.isArray(p.registros)) throw new Error("La copia de respaldo tiene un periodo mal formado.");
    return { id: p.id, tipo: p.tipo === "historico" ? "historico" : "actual", guardado: p.guardado ?? new Date().toISOString(), registros: asegurarCarrera(finalizar(p.registros)) };
  });
  // Los respaldos anteriores a la pestaña Cupos no traen este campo.
  const cupos = o.cupos && typeof o.cupos === "object" && !Array.isArray(o.cupos) ? o.cupos : {};
  return { periodos, parametros: o.parametros && typeof o.parametros === "object" ? o.parametros : null, cupos };
}

// ---------------------------------------------------------------------------
// localStorage
// ---------------------------------------------------------------------------

export function leerPref(clave, defecto = null) {
  try {
    const v = localStorage.getItem("rendimiento." + clave);
    return v === null ? defecto : JSON.parse(v);
  } catch {
    return defecto;
  }
}

export function guardarPref(clave, valor) {
  try {
    localStorage.setItem("rendimiento." + clave, JSON.stringify(valor));
    return true;
  } catch {
    return false;
  }
}

export function borrarPref(clave) {
  try { localStorage.removeItem("rendimiento." + clave); } catch { /* sin almacenamiento */ }
}

// ---------------------------------------------------------------------------
// Configuración de Cupos: una por carrera, en localStorage ("cupos.<carrera>").
// ---------------------------------------------------------------------------

const PREFIJO_CUPOS = "cupos.";

export function leerCupos(carrera) {
  return leerPref(PREFIJO_CUPOS + carrera, null);
}

export function guardarCupos(carrera, cfg) {
  return guardarPref(PREFIJO_CUPOS + carrera, cfg);
}

// Toda la configuración de cupos guardada, por carrera, para el respaldo.
export function leerTodosCupos(slugs) {
  const out = {};
  for (const s of slugs) {
    const c = leerCupos(s);
    if (c && typeof c === "object") out[s] = c;
  }
  return out;
}
