// Piezas compartidas por las vistas: encabezado, estados vacío, de carga y de error.
import { html } from "../dom.js";

export function cabecera(titulo, texto = "") {
  return html`<header class="vista__cab"><h1>${titulo}</h1>${texto ? html`<p class="lead">${texto}</p>` : ""}</header>`;
}

export function bloqueVacio(titulo, texto, accion = { href: "#/cargar", texto: "Cargar notas" }) {
  return html`<div class="vacio" role="status">
    <h2>${titulo}</h2>
    <p>${texto}</p>
    <a class="btn btn--primary" href="${accion.href}">${accion.texto}</a>
  </div>`;
}

export function bloqueError(titulo, detalle, accionTexto = "Volver a intentar") {
  return html`<div class="error-bloque" role="alert">
    <h2>${titulo}</h2>
    <p>${detalle}</p>
    <button class="btn" type="button" data-accion="reintentar">${accionTexto}</button>
  </div>`;
}

// Esqueleto con la forma de lo que viene: cifras, un gráfico y una tabla.
export function esqueletoVista() {
  const fila = html`<span class="esq esq--fila"></span>`;
  return html`<div class="vista__cuerpo" aria-busy="true" aria-label="Cargando datos">
    <div class="esq-cifras"><span class="esq esq--cifra"></span><span class="esq esq--cifra"></span><span class="esq esq--cifra"></span><span class="esq esq--cifra"></span><span class="esq esq--cifra"></span></div>
    <span class="esq esq--grafico"></span>
    <div class="esq-tabla">${fila}${fila}${fila}${fila}${fila}</div>
    <p class="visually-hidden" role="status">Cargando datos.</p>
  </div>`;
}

export function cifra(etiqueta, valor, nota = "", grande = false) {
  return html`<div class="cifra${grande ? " cifra--lider" : ""}"><dt>${etiqueta}</dt><dd><span class="medido cifra__valor">${valor}</span>${nota ? html`<span class="cifra__nota">${nota}</span>` : ""}</dd></div>`;
}

// Encabezado de columna ordenable (botón dentro del th).
export function thOrden(etiqueta, clave, orden, dir, extra = "") {
  const activo = orden === clave;
  const aria = activo ? (dir === "desc" ? "descending" : "ascending") : "none";
  return html`<th scope="col" aria-sort="${aria}" class="${extra}"><button class="th-orden" type="button" data-orden="${clave}" data-foco="th-${clave}">${etiqueta}<svg class="th-orden__marca${activo ? " is-activa" : ""}${activo && dir === "desc" ? " is-desc" : ""}" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M5 1.5 9 8.5H1z"/></svg></button></th>`;
}

// Siguiente dirección al pulsar una columna.
export function siguienteOrden(actual, dirActual, clave, defecto = "asc") {
  if (actual === clave) return dirActual === "asc" ? "desc" : "asc";
  return defecto;
}

export function opciones(lista, seleccionado, todas = "") {
  const base = todas ? [html`<option value="">${todas}</option>`] : [];
  return [...base, ...lista.map(([v, t]) => html`<option value="${v}"${String(v) === String(seleccionado) ? " selected" : ""}>${t}</option>`)];
}
