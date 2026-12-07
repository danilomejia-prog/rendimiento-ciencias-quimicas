// Pruebas con datos 100 % sintéticos (nombres y cédulas inventados). Ejecutar: node --test web/tests
import test from "node:test";
import assert from "node:assert/strict";
import { parsearPaginas } from "../js/lectores/pdf.js";
import { leerCsvTexto, decodificar, plantillaCsv } from "../js/lectores/csv.js";
import { aNumero, separarEstudiante, limpiarDocente } from "../js/lectores/normalizar.js";
import { leerRespaldo, crearRespaldo } from "../js/almacen.js";
import { proyectar, resumenGlobal, poissonBinomial, parametrosPorDefecto, simularEstudiante } from "../js/proyeccion.js";

const it = (str, x, y, w = str.length * 4) => ({ str, x, y, w });
const COLS = [423.8 + 13.4, 457.1 + 9.6, 501.8 + 13.4, 534.4 + 9.6, 582.8 + 13.4, 616.1 + 9.6, 663.8 + 13.4, 697.1 + 9.6];

function paginaSintetica() {
  const items = [it("Periodo:", 36, 464), it("209901 - PAO1 Sintetico", 115, 464),
    it("Curso:", 37, 446), it("XXXX-001 CURSO DE PRUEBA", 71, 446), it("NRC:", 640, 446), it("9001", 691, 446), it("Grupo:", 750, 446), it("G1", 782, 446),
    it("Docente:", 37, 434), it("0000000001 - DOCENTE PRUEBA UNO - C00000001", 72, 434), it("Es Calificable:", 640, 434), it("SI", 691, 434),
    it("#", 36, 420), it("Program a", 53, 420)];
  ["/100", "/25", "/100", "/20", "/100", "/25", "/100", "/30"].forEach((s, i) => items.push(it(s, COLS[i] - s.length * 3.2, 408, s.length * 3.2)));
  items.push(it("Final", 720, 408, 17));
  const fila = (n, ced, nombre, cod, nums, y) => {
    items.push(it(String(n), 36, y), it("Ingeniería Ambiental", 54, y), it(ced, 144, y), it(`${nombre} - ${cod}`, 192, y), it("CURSANDO", 768, y));
    nums.forEach(([col, v]) => items.push(it(v, COLS[col] - v.length * 3.4, y, v.length * 3.4)));
  };
  fila(1, "9000000001", "PEREZ SINTETICO ANA", "C99000001", [[0, "80.00"], [1, "20.00"], [2, "60.00"], [3, "12.00"]], 393);
  fila(2, "9000000002", "LOPEZ FICTICIO LUIS", "C99000002", [[0, "50.00"], [1, "12.50"]], 381);
  fila(3, "9000000003", "RUIZ INVENTADO MARTA", "C99000003", [], 369);
  return [{ alto: 600, items }];
}

test("PDF sintético: curso, periodo y asignación de números por columna", () => {
  const { registros, avisos, info } = parsearPaginas(paginaSintetica());
  assert.equal(registros.length, 3);
  assert.equal(info.cursos, 1);
  assert.equal(registros[0].periodo, "209901 - PAO1 Sintetico");
  assert.equal(registros[0].nrc, "9001");
  assert.equal(registros[0].docente, "DOCENTE PRUEBA UNO");
  assert.deepEqual([registros[0].AI, registros[0].EI], [80, 60]);
  assert.equal(registros[1].AI, 50);
  assert.equal(registros[1].EI, null);
  assert.equal(registros[2].AI, null);
  assert.equal(registros[0].estudiante, "PEREZ SINTETICO ANA");
  assert.equal(registros[0].codigo, "C99000001");
  assert.equal(avisos.length, 0);
});

test("PDF: curso no calificable queda calificable=false", () => {
  const p = paginaSintetica();
  p[0].items.find((x) => x.str === "SI").str = "NO";
  const { registros } = parsearPaginas(p);
  assert.ok(registros.every((r) => r.calificable === false));
});

const CSV = "periodo;curso;nrc;grupo;docente;identificacion estudiante;estudiante;Aprovechamiento I /100;Exámen Interciclo /100;nota final\n"
  + "209901;CURSO PRUEBA;9001;G1;DOC UNO;9000000001;PEREZ SINTETICO ANA - C99000001;80,5;60;\n"
  + "209901;CURSO PRUEBA;9001;G1;DOC UNO;9000000002;LOPEZ FICTICIO LUIS - C99000002;\"50,00\";;\n";

test("CSV NOVA: coma decimal, encabezados y código", () => {
  const { registros, info } = leerCsvTexto(CSV);
  assert.equal(registros.length, 2);
  assert.equal(info.separador, ";");
  assert.equal(registros[0].AI, 80.5);
  assert.equal(registros[0].EI, 60);
  assert.equal(registros[1].EI, null);
  assert.equal(registros[0].codigo, "C99000001");
});

test("CSV: plantilla simple y codificación windows-1252", () => {
  const plantilla = "cedula;estudiante;curso;nrc;grupo;docente;periodo;AI;EI;AII;EF\n9000000001;MUÑOZ PRUEBA;C;1;G1;D;P1;70;80;;\n";
  const bytes = Uint8Array.from(Buffer.from(plantilla, "latin1"));
  const { texto, codificacion } = decodificar(bytes);
  assert.equal(codificacion, "windows-1252");
  const { registros } = leerCsvTexto(texto);
  assert.equal(registros[0].estudiante, "MUÑOZ PRUEBA");
  assert.equal(registros[0].AI, 70);
  assert.equal(plantillaCsv().startsWith("\ufeffcedula;estudiante"), true);
});

test("CSV: falta de columnas obligatorias lanza error", () => {
  assert.throws(() => leerCsvTexto("a;b\n1;2\n"), /obligatoria/);
});

test("utilidades de normalización", () => {
  assert.equal(aNumero("1.234,5"), 1234.5);
  assert.equal(aNumero("73,00"), 73);
  assert.equal(aNumero(" "), null);
  assert.deepEqual(separarEstudiante("A B - C000123"), ["A B", "C000123"]);
  assert.equal(limpiarDocente("0702774936 - NOMBRE X - C00109473"), "NOMBRE X");
});

function sintetico() {
  const regs = [];
  for (let i = 0; i < 40; i++) {
    const base = 30 + (i * 60) / 40;
    regs.push({ periodo: "P", programa: "", curso_id: "X", curso: "C", nrc: "1", grupo: "G1", calificable: true, docente: "D", cedula: String(9000000000 + i), estudiante: `EST ${i}`, codigo: "", AI: base, EI: base, AII: null, EF: null, nota_reportada: null, estado: "" });
  }
  return regs;
}

test("proyección sobre datos sintéticos: coherencia básica", () => {
  const p = proyectar(sintetico());
  const g = resumenGlobal(p);
  assert.equal(g.registros, 40);
  assert.ok(g.aprobaciones_esperadas > 0 && g.aprobaciones_esperadas < 40);
  assert.ok(g.aprobaciones_min_90 <= g.aprobaciones_esperadas && g.aprobaciones_esperadas <= g.aprobaciones_max_90);
  const peor = p[0], mejor = p[39];
  assert.ok(peor.prob_aprobar < mejor.prob_aprobar);
  const s = simularEstudiante(mejor, { AII: 100, EF: 100 }, 60);
  assert.equal(s.aprueba, true);
});

test("Poisson-binomial suma 1", () => {
  const d = poissonBinomial([0.2, 0.5, 0.9]);
  assert.ok(Math.abs(d.reduce((a, b) => a + b, 0) - 1) < 1e-12);
});

test("respaldo: ida y vuelta y rechazo de archivos ajenos", () => {
  const txt = crearRespaldo([{ id: "P", tipo: "historico", guardado: "2099-01-01", registros: sintetico() }], parametrosPorDefecto());
  const r = leerRespaldo(txt);
  assert.equal(r.periodos[0].tipo, "historico");
  assert.equal(r.periodos[0].registros.length, 40);
  assert.throws(() => leerRespaldo('{"x":1}'), /respaldo/);
  assert.throws(() => leerRespaldo("no json"), /JSON/);
});

// ---------------------------------------------------------------- carreras
import { carreraDePrograma, carreraDeRegistro, CARRERAS, esSlug } from "../js/carreras.js";
import { asegurarCarrera } from "../js/almacen.js";

test("carrera: se asigna desde el programa, con el orden que evita confundir Bioquímica con Química", () => {
  assert.equal(carreraDePrograma("Ingeniería Ambiental"), "ambiental");
  assert.equal(carreraDePrograma("65CQPIAMB01 - Ingeniería Ambiental"), "ambiental");
  assert.equal(carreraDePrograma("INGENIERIA QUIMICA"), "quimica");
  assert.equal(carreraDePrograma("Ingeniería Química"), "quimica");
  assert.equal(carreraDePrograma("Ingeniería Industrial"), "industrial");
  assert.equal(carreraDePrograma("Bioquímica y Farmacia"), "bioquimica");
  assert.equal(carreraDePrograma("BIOQUIMICA Y FARMACIA"), "bioquimica");
  assert.equal(carreraDePrograma("Química Farmacéutica"), "quimica");
  assert.equal(carreraDePrograma("Facultad de Farmacia"), "bioquimica");
  assert.equal(carreraDePrograma("Medicina"), "");
  assert.equal(carreraDePrograma(""), "");
  assert.equal(carreraDePrograma(undefined), "");
});

test("carrera: lista, registros sin campo y datos antiguos", () => {
  assert.deepEqual(CARRERAS.map((c) => c.slug), ["ambiental", "quimica", "industrial", "bioquimica"]);
  assert.ok(esSlug("quimica") && !esSlug("otra") && !esSlug(""));
  assert.equal(carreraDeRegistro({ programa: "Ingeniería Química" }), "quimica");
  assert.equal(carreraDeRegistro({ programa: "Otro programa" }, "industrial"), "industrial");
  assert.equal(carreraDeRegistro({ carrera: "bioquimica", programa: "Ingeniería Química" }), "bioquimica");
  // Datos guardados antes de las carreras: sin campo, se deriva del programa; sin programa, Ambiental.
  const r = asegurarCarrera([{ programa: "Ingeniería Industrial" }, { programa: "" }, { programa: "x", carrera: "quimica" }]);
  assert.deepEqual(r.map((x) => x.carrera), ["industrial", "ambiental", "quimica"]);
});

test("respaldo: conserva la carrera y deriva la de respaldos antiguos", () => {
  const base = { periodo: "209901", programa: "Ingeniería Química", curso_id: "X", curso: "C", nrc: "1", grupo: "G1", calificable: true, docente: "D", cedula: "9000000001", estudiante: "A", codigo: "C1", AI: 50, EI: null, AII: null, EF: null, nota_reportada: null, estado: "" };
  const txt = JSON.stringify({ formato: "rendimiento-ambiental", version: 1, periodos: [{ id: "209901", tipo: "actual", registros: [base, { ...base, cedula: "9000000002", carrera: "industrial" }] }], parametros: null });
  const { periodos } = leerRespaldo(txt);
  assert.deepEqual(periodos[0].registros.map((r) => r.carrera), ["quimica", "industrial"]);
});
