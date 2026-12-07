// Carreras de la Facultad de Ciencias Químicas y asignación a partir del programa de NOVA.

export const CARRERAS = [
  { slug: "ambiental", nombre: "Ingeniería Ambiental" },
  { slug: "quimica", nombre: "Ingeniería Química" },
  { slug: "industrial", nombre: "Ingeniería Industrial" },
  { slug: "bioquimica", nombre: "Bioquímica y Farmacia" },
];

export const SLUGS = CARRERAS.map((c) => c.slug);
export const esSlug = (s) => SLUGS.includes(s);
export const carreraPorSlug = (s) => CARRERAS.find((c) => c.slug === s) ?? null;
export const nombreCarrera = (s) => carreraPorSlug(s)?.nombre ?? "";

// Sin tildes y en mayúsculas.
const normalizar = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();

// "65CQPIAMB01 - Ingeniería Ambiental" -> "ambiental". Devuelve "" si no corresponde a ninguna.
// El orden importa: "Bioquímica" contiene "QUIMICA".
export function carreraDePrograma(programa) {
  const t = normalizar(programa);
  if (t.includes("BIOQUIMICA") || t.includes("FARMACIA")) return "bioquimica";
  if (t.includes("AMBIENTAL")) return "ambiental";
  if (t.includes("INDUSTRIAL")) return "industrial";
  if (t.includes("QUIMICA")) return "quimica";
  return "";
}

// Carrera de un registro: la guardada si es válida; si no, la derivada del programa; si no, `respaldo`.
export function carreraDeRegistro(r, respaldo = "") {
  if (esSlug(r?.carrera)) return r.carrera;
  return carreraDePrograma(r?.programa) || respaldo;
}
