// Malla en PDF y cupos por nivel. Datos ficticios con la disposición del reporte de NOVA.
import { test } from "node:test";
import assert from "node:assert/strict";
import { codigosPrerrequisito, parsearMalla } from "../js/lectores/malla.js";
import { aplicarMallaPdf, calcularCupos, cfgPorDefecto, mallaEfectiva } from "../js/cuposcfg.js";

const ALTO = 842;
// Una línea: [x, texto] en la altura `top` (desde arriba). Ancho aproximado por carácter.
const linea = (top, ...partes) => partes.map(([x, str]) => ({ str, x, y: ALTO - top, w: str.length * 4.5 }));

const pagina1 = [
  ...linea(91, [38, "Nivel Académico: Grado"]),
  ...linea(119, [38, "Program a:"], [119, "65CQPIAMB01 - Ingeniería Ambiental"]),
  ...linea(133, [38, "Malla:"], [119, "202564 - Malla de prueba"]),
  ...linea(181, [41, "Cod. Leg"], [80, "Código"], [131, "Curso"], [242, "No."], [375, "Prerrequisitos (PR); Correquisitos (CR)"]),
  ...linea(189, [236, "ACD"], [259, "APE"], [281, "AA"], [297, "Cred/Hor"]),
  ...linea(202, [41, "CQPIAMB01 - Nivel 1"]),
  ...linea(214, [41, "11111"], [69, "AAAA-00001"], [130, "MATEMÁTICA"], [233, "1.00"], [256, "1.00"], [278, "1.00"], [302, "3.00"]),
  ...linea(243, [41, "11112"], [69, "AAAA-00002"], [130, "QUÍMICA DE"], [233, "0.67"], [256, "0.67"], [278, "0.67"], [302, "2.00"]),
  ...linea(254, [130, "PRUEBA"]),
  ...linea(280, [44, "Total Cursos: 2"]),
  ...linea(300, [41, "CQPIAMB02 - Nivel 2"]),
  ...linea(320, [41, "11113"], [69, "AAAA-00003"], [130, "MATEMÁTICA II"], [233, "1.00"], [256, "1.00"], [278, "1.00"], [302, "3.00"], [322, "PR: AAAA-00001 / Matemática Y AAAA-"]),
  ...linea(331, [322, "00002 / Química de prueba Y IDIO-00215 / Inglés."]),
  ...linea(350, [69, "AAAA-00004"], [130, "PROYECTO"], [233, "0.67"], [256, "0.67"], [278, "0.67"], [302, "2.00"]),
  ...linea(800, [38, "Tipo: Reporte"]),
];

test("lee niveles, nombres en varias líneas y prerrequisitos partidos", () => {
  const r = parsearMalla([{ alto: ALTO, items: pagina1 }]);
  assert.equal(r.programa, "65CQPIAMB01 - Ingeniería Ambiental");
  assert.deepEqual(r.niveles, [1, 2]);
  assert.deepEqual(r.materias.map((m) => [m.curso_id, m.nivel, m.curso, m.creditos]), [
    ["AAAA-00001", 1, "MATEMÁTICA", 3],
    ["AAAA-00002", 1, "QUÍMICA DE PRUEBA", 2],
    ["AAAA-00003", 2, "MATEMÁTICA II", 3],
    ["AAAA-00004", 2, "PROYECTO", 2],
  ]);
  assert.deepEqual(r.pares, [{ de: "AAAA-00001", a: "AAAA-00003" }, { de: "AAAA-00002", a: "AAAA-00003" }]);
  assert.deepEqual(r.externos, ["IDIO-00215"]);
});

test("solo cuentan los prerrequisitos, no los correquisitos", () => {
  assert.deepEqual(codigosPrerrequisito("PR: AAAA-00001 / X Y BBBB- 00002 / Y CR: CCCC-00003 / Z"), ["AAAA-00001", "BBBB-00002"]);
});

// Estudiantes ficticios: E1 y E2 en nivel 1; E3 en nivel 2 repite AAAA-00001.
const reg = (cedula, curso_id, nrc) => ({ periodo: "P", carrera: "ambiental", cedula, curso_id, curso: curso_id, nrc, grupo: "G1", calificable: true });
const fila = (cedula, curso_id, nrc, p) => ({ ...reg(cedula, curso_id, nrc), prob_aprobar: p, categoria: "Bajo riesgo" });

test("cupos por nivel: repitentes, promovidos y nivelación", () => {
  const r = parsearMalla([{ alto: ALTO, items: pagina1 }]);
  const cfg = { ...aplicarMallaPdf(cfgPorDefecto(), r, "2026-12-07"), admision: 10 };
  assert.deepEqual(cfg.primer_nivel, ["AAAA-00001", "AAAA-00002"]);
  // PROYECTO (nivel 2, sin prerrequisitos) recibe a quienes cursan el nivel 1.
  assert.ok(mallaEfectiva(cfg).some((p) => p.a === "AAAA-00004" && p.origen === "nivel"));

  const proy = [
    fila("E1", "AAAA-00001", 1, 0.8), fila("E1", "AAAA-00002", 2, 0.5),
    fila("E2", "AAAA-00001", 1, 0.5),
    fila("E3", "AAAA-00001", 1, 0.9),
  ];
  const { filas, porNivel, estudiantes: est } = calcularCupos({ proy, registros: proy.map(({ prob_aprobar, categoria, ...x }) => x), cfg });
  // Estudiantes distintos: cada actual una vez (no una vez por materia) más los 10 de nivelación.
  assert.equal(est.actuales, 3);
  assert.equal(est.nivelacion, 10);
  assert.ok(est.continuan <= 3 && est.esperados <= 13);
  assert.ok(Math.abs(est.esperados - est.continuan - 10) < 0.11);
  const f = Object.fromEntries(filas.map((x) => [x.curso_id, x]));
  // Nivel 1: repitentes (1-p) más 10 de nivelación.
  assert.equal(f["AAAA-00001"].repitentes_esperados, 0.8); // 0,2 + 0,5 + 0,1
  assert.equal(f["AAAA-00001"].nuevos, 10);
  // MATEMÁTICA II: E1 cursa ambos prerrequisitos (0,8 × 0,5); E2 y E3 cursan solo AAAA-00001
  // y AAAA-00002 es de su nivel: se da por aprobado (0,5 y 0,9).
  assert.equal(f["AAAA-00003"].promovidos_esperados, 1.8);
  assert.equal(f["AAAA-00003"].nivel, 2);
  assert.deepEqual(porNivel.map((n) => n.nivel), [1, 2]);
  assert.equal(porNivel[0].nuevos, 20);
});

test("un prerrequisito de nivel superior al del estudiante bloquea la promoción", () => {
  const r = parsearMalla([{ alto: ALTO, items: pagina1 }]);
  const cfg = aplicarMallaPdf(cfgPorDefecto(), r);
  // Materia de nivel 3 que pide AAAA-00001 (nivel 1) y AAAA-00003 (nivel 2).
  cfg.malla.push({ de: "AAAA-00001", a: "AAAA-00005" }, { de: "AAAA-00003", a: "AAAA-00005" });
  cfg.niveles["AAAA-00005"] = 3;
  cfg.extras.push({ curso_id: "AAAA-00005", curso: "AVANZADA" });
  const proy = [fila("E1", "AAAA-00001", 1, 0.8), fila("E9", "AAAA-00001", 1, 0.6), fila("E9", "AAAA-00003", 3, 0.5)];
  const { filas } = calcularCupos({ proy, registros: proy.map(({ prob_aprobar, categoria, ...x }) => x), cfg });
  const av = filas.find((x) => x.curso_id === "AAAA-00005");
  // E1 está en nivel 1 y no ha cursado AAAA-00003 (nivel 2): no entra. E9 cursa ambos: 0,6 × 0,5.
  assert.equal(av.promovidos_esperados, 0.3);
});
