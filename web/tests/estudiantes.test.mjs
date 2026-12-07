// Resumen por estudiante: cada estudiante cuenta una vez. Datos ficticios.
import { test } from "node:test";
import assert from "node:assert/strict";
import { resumenPorEstudiante } from "../js/proyeccion.js";

const fila = (cedula, p, categoria, extra = {}) => ({
  periodo: "P1", cedula, prob_aprobar: p, categoria,
  rendimiento_actual: 70, proy_baja: 55, proyeccion: 65, proy_alta: 75, alerta_interciclo: false, ...extra,
});

const proy = [
  fila("A", 0.9, "Bajo riesgo"),
  fila("A", 0.1, "Crítico", { alerta_interciclo: true, proyeccion: 40, proy_alta: 50, proy_baja: 30, rendimiento_actual: 30 }),
  fila("B", 0.8, "Bajo riesgo"),
  fila("C", 0.5, "Riesgo moderado", { proy_baja: 50 }),
  fila("D", 0.7, "Sin notas"),
];

test("cada estudiante cuenta una vez, por su peor materia", () => {
  const e = resumenPorEstudiante(proy, 60);
  assert.equal(e.estudiantes, 3);
  assert.equal(e.por_categoria["Crítico"], 1);
  assert.equal(e.por_categoria["Bajo riesgo"], 1);
  assert.equal(e.por_categoria["Riesgo moderado"], 1);
  assert.equal(Object.values(e.por_categoria).reduce((a, b) => a + b, 0), 3);
  assert.equal(e.en_peligro, 1);
  assert.equal(e.alerta_interciclo, 1);
  assert.deepEqual(e.rendimiento_promedio, [50, 70, 70]);
});

test("aprobar todo y materias perdidas esperadas", () => {
  const e = resumenPorEstudiante(proy, 60);
  // A: 0,9 × 0,1 = 0,09; B: 0,8; C: 0,5
  assert.equal(e.aprueban_todo_esperados, 1.4);
  assert.equal(e.pierden_alguna_esperados, 1.6);
  const perd = Object.fromEntries(e.perdidas_esperadas.map((x) => [x.materias, x.estudiantes]));
  // P(A pierde 0)=0,09, 1=0,82, 2=0,09; B: 0,8/0,2; C: 0,5/0,5
  assert.equal(perd["0"], 1.4);
  assert.equal(perd["1"], 1.5);
  assert.equal(perd["2"], 0.1);
  assert.equal(perd["3 o más"], 0);
  const suma = e.perdidas_esperadas.reduce((a, x) => a + x.estudiantes, 0);
  assert.ok(Math.abs(suma - e.estudiantes) < 1e-9);
});

test("escenarios cuentan estudiantes que aprueban todas sus materias", () => {
  const e = resumenPorEstudiante(proy, 60);
  const [baja, base, alta] = e.escenarios.map((x) => x.aprueban);
  assert.equal(baja, 0); // nadie llega a 60 con −1σ
  assert.equal(base, 2); // B y C
  assert.equal(alta, 2); // A no aprueba la crítica ni con +1σ
  assert.ok(e.escenarios.every((x) => x.total === 3));
});
