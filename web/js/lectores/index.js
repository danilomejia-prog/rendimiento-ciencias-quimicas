// Despacha según la extensión del archivo. Todo ocurre en el navegador: el archivo no se envía a ningún servidor.
import { leerCsv } from "./csv.js";
import { leerPdf } from "./pdf.js";

export async function leerArchivo(file) {
  const n = file.name.toLowerCase();
  const buffer = await file.arrayBuffer();
  if (n.endsWith(".pdf")) return leerPdf(buffer);
  if (n.endsWith(".csv") || n.endsWith(".txt")) return leerCsv(buffer, file.name);
  throw new Error(`Tipo de archivo no soportado: ${file.name}. Usa PDF o CSV.`);
}
