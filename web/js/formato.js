// Formato de números y fechas en es-EC (coma decimal).

const cache = new Map();
function nf(dec, dmin = dec) {
  const k = `${dec}|${dmin}`;
  if (!cache.has(k)) cache.set(k, new Intl.NumberFormat("es-EC", { minimumFractionDigits: dmin, maximumFractionDigits: dec }));
  return cache.get(k);
}

export const esNum = (v) => typeof v === "number" && Number.isFinite(v);

// n(71.84, 1) -> "71,8"
export function n(v, dec = 1, fijo = true) {
  return esNum(v) ? nf(dec, fijo ? dec : 0).format(v) : "sin dato";
}

// pct(71.8) -> "71,8 %" (con espacio duro antes del signo)
export function pct(v, dec = 1) {
  return esNum(v) ? `${n(v, dec)} %` : "sin dato";
}

// Probabilidad 0..1 -> "87 %"
export function prob(v) {
  return esNum(v) ? `${n(v * 100, 0)} %` : "sin dato";
}

export function fechaHora(iso) {
  try {
    return new Intl.DateTimeFormat("es-EC", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
  } catch {
    return String(iso ?? "");
  }
}

// Número tal como lo escribe Excel en es-EC dentro de un CSV: coma decimal.
export const csvNum = (v, dec = 2) => (esNum(v) ? v.toFixed(dec).replace(".", ",") : "");

export function csvCelda(v) {
  const s = String(v ?? "");
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// CSV con BOM UTF-8 y separador ';' para que Excel lo abra bien.
export function construirCsv(encabezados, filas) {
  const lineas = [encabezados.map(csvCelda).join(";"), ...filas.map((f) => f.map(csvCelda).join(";"))];
  return "﻿" + lineas.join("\r\n") + "\r\n";
}

export function descargar(nombre, contenido, tipo = "text/csv;charset=utf-8") {
  const blob = new Blob([contenido], { type: tipo });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const pluralizar = (cant, uno, varios) => `${n(cant, 0)} ${cant === 1 ? uno : varios}`;
