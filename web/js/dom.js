// Plantillas HTML con escape automático. Todo valor interpolado se escapa salvo que sea un `Seguro`.

export class Seguro {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ESC[c]);

const unir = (v) => {
  if (v instanceof Seguro) return v.s;
  if (Array.isArray(v)) return v.map(unir).join("");
  return esc(v);
};

export function html(cadenas, ...valores) {
  let o = cadenas[0];
  valores.forEach((v, i) => { o += unir(v) + cadenas[i + 1]; });
  return new Seguro(o);
}

export const crudo = (s) => new Seguro(s);
export const poner = (el, seguro) => { el.innerHTML = seguro.s; };
export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];

// Orden de cadenas respetando tildes y la ñ.
export const cmp = (a, b) => String(a ?? "").localeCompare(String(b ?? ""), "es");

export function ordenar(filas, clave, dir = "asc") {
  const f = dir === "desc" ? -1 : 1;
  return [...filas].sort((a, b) => {
    const x = clave(a);
    const y = clave(b);
    if (x === y) return 0;
    if (x === null || x === undefined) return 1;
    if (y === null || y === undefined) return -1;
    return (typeof x === "number" && typeof y === "number" ? x - y : cmp(x, y)) * f;
  });
}
