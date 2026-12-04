// Lector de CSV de NOVA (separador ';', decimales con coma) y de la plantilla simple propia:
//   cedula;estudiante;curso;nrc;grupo;docente;periodo;AI;EI;AII;EF     (notas /100)
// Port de lectores/csv_nova.py.

import { COMP, aNumero, completarComponentes, deduplicar, finalizar, infoFilas, limpiarDocente, separarEstudiante } from "./normalizar.js";

export const PLANTILLA_COLUMNAS = ["cedula", "estudiante", "curso", "nrc", "grupo", "docente", "periodo", "AI", "EI", "AII", "EF"];

export function plantillaCsv() {
  return "﻿" + PLANTILLA_COLUMNAS.join(";") + "\r\n";
}

// Normaliza un encabezado: sin tildes, minúsculas, solo alfanumérico.
export function clave(texto) {
  return String(texto).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

const MAPA = {
  periodo: "periodo", programa: "programa", idcurso: "curso_id", curso: "curso",
  nrc: "nrc", grupo: "grupo", escalificable: "calificable", docente: "docente",
  identificacionestudiante: "cedula", identificacion: "cedula", cedula: "cedula",
  estudiante: "estudiante", notafinal: "nota_reportada", estado: "estado",
  aprovechamientoi100: "AI100", aprovechamientoi25: "AI25",
  exameninterciclo100: "EI100", exameninterciclo20: "EI20",
  aprovechamientoii100: "AII100", aprovechamientoii25: "AII25",
  examenfinal100: "EF100", examenfinal30: "EF30",
  ai: "AI100", ei: "EI100", aii: "AII100", ef: "EF100",
};

// UTF-8 primero; si hay caracteres de reemplazo, reintenta con windows-1252.
export function decodificar(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const utf = new TextDecoder("utf-8").decode(u8).replace(/^﻿/, "");
  if (!utf.includes("�")) return { texto: utf, codificacion: "utf-8" };
  return { texto: new TextDecoder("windows-1252").decode(u8).replace(/^﻿/, ""), codificacion: "windows-1252" };
}

export function detectarSeparador(texto) {
  const primera = texto.replace(/^﻿/, "").split(/\r?\n/)[0] ?? "";
  const cuentas = [";", ",", "\t", "|"].map((s) => [s, primera.split(s).length - 1]);
  const mejor = cuentas.reduce((a, b) => (b[1] > a[1] ? b : a));
  return mejor[1] > 0 ? mejor[0] : ";";
}

// Parser CSV con comillas (admite separadores y saltos de línea dentro de comillas).
export function parsearCsv(texto, sep) {
  const filas = [];
  let fila = [];
  let campo = "";
  let comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (comillas) {
      if (ch === '"') {
        if (texto[i + 1] === '"') { campo += '"'; i++; } else comillas = false;
      } else campo += ch;
    } else if (ch === '"') comillas = true;
    else if (ch === sep) { fila.push(campo); campo = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && texto[i + 1] === "\n") i++;
      fila.push(campo); campo = "";
      filas.push(fila); fila = [];
    } else campo += ch;
  }
  if (campo !== "" || fila.length) { fila.push(campo); filas.push(fila); }
  return filas.filter((f) => f.some((c) => c.trim() !== ""));
}

export function leerCsvTexto(texto, { codificacion = "utf-8", nombre = "" } = {}) {
  const avisos = [];
  const sep = detectarSeparador(texto);
  const filasCrudas = parsearCsv(texto, sep);
  if (!filasCrudas.length) throw new Error(`El archivo ${nombre || "CSV"} está vacío.`);
  const encabezados = filasCrudas[0].map((c) => c.trim());
  const ren = new Map(); // índice -> campo
  const vistos = new Set();
  encabezados.forEach((col, i) => {
    const k = clave(col);
    if (k === "") return;
    const campo = MAPA[k];
    if (campo && !vistos.has(campo)) { ren.set(i, campo); vistos.add(campo); }
  });
  const ignoradas = encabezados.filter((c, i) => !ren.has(i) && !["", "tipocalificacion", "observacion"].includes(clave(c)));
  if (ignoradas.length) avisos.push("Columnas no reconocidas (ignoradas): " + ignoradas.join(", "));
  for (const obligatoria of ["cedula", "nrc"]) {
    if (!vistos.has(obligatoria)) throw new Error(`Falta la columna obligatoria '${obligatoria}' en ${nombre || "el CSV"}.`);
  }
  if (!vistos.has("estudiante")) throw new Error("Falta la columna 'estudiante'.");

  const crudas = filasCrudas.slice(1).map((f) => {
    const o = {};
    for (const [i, campo] of ren) o[campo] = (f[i] ?? "").trim();
    return o;
  });

  let salida = crudas.map((d) => {
    const [est, cod] = separarEstudiante(d.estudiante ?? "");
    const c100 = Object.fromEntries(COMP.map((k) => [k, aNumero(d[k + "100"])]));
    const pond = { AI: aNumero(d.AI25), EI: aNumero(d.EI20), AII: aNumero(d.AII25), EF: aNumero(d.EF30) };
    const cal = String(d.calificable ?? "SI").trim().toUpperCase();
    return {
      periodo: d.periodo ?? "", programa: d.programa ?? "", curso_id: d.curso_id ?? "", curso: d.curso ?? "",
      nrc: (d.nrc ?? "").replace(/\.0$/, ""), grupo: d.grupo ?? "", docente: limpiarDocente(d.docente ?? ""),
      cedula: d.cedula ?? "", estudiante: est, codigo: cod, estado: d.estado ?? "",
      calificable: !["NO", "N", "FALSE", "0"].includes(cal),
      nota_reportada: aNumero(d.nota_reportada),
      ...completarComponentes(c100, pond),
    };
  });

  const malas = salida.filter((r) => r.cedula === "" || r.nrc === "").length;
  if (malas) {
    avisos.push(`${malas} fila(s) sin cédula o NRC fueron omitidas.`);
    salida = salida.filter((r) => r.cedula !== "" && r.nrc !== "");
  }
  if (salida.every((r) => r.curso_id === "")) salida.forEach((r) => (r.curso_id = r.curso));
  if (salida.some((r) => r.periodo === "")) {
    avisos.push("Hay filas sin periodo; se asignó 'Sin periodo'. Edita el CSV si quieres indicarlo.");
    salida.forEach((r) => { if (r.periodo === "") r.periodo = "Sin periodo"; });
  }
  if (salida.some((r) => COMP.some((k) => r[k] !== null && (r[k] < 0 || r[k] > 100)))) avisos.push("Hay notas fuera del rango 0-100; revísalas.");
  const dup = salida.length - deduplicar(salida).length;
  if (dup) avisos.push(`${dup} fila(s) repetidas (periodo, NRC, cédula); al guardar se conserva la última.`);
  const registros = finalizar(salida);
  return { registros, avisos, info: { codificacion, separador: sep, ...infoFilas(registros) } };
}

export function leerCsv(buffer, nombre = "") {
  const { texto, codificacion } = decodificar(buffer);
  return leerCsvTexto(texto, { codificacion, nombre });
}
