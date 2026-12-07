// Pruebas de Cupos con datos 100 % sintéticos. Ejecutar: node --test web/tests
import test from "node:test";
import assert from "node:assert/strict";
import { catalogoMaterias, opcionesCuposPorDefecto, proyectarCupos, resumenCupos, sugerirMalla } from "../js/cupos.js";
import { calcularCupos, crearMallaCsv, leerMallaCsv, normalizarCfg } from "../js/cuposcfg.js";
import { crearRespaldo, leerRespaldo } from "../js/almacen.js";

const cerca = (a, b, tol = 0.051) => assert.ok(Math.abs(a - b) <= tol, `${a} no está cerca de ${b}`);

// Una fila proyectada (calificable) y su fila de registro.
const proy = (ced, id, curso, p) => ({ cedula: ced, curso_id: id, curso, prob_aprobar: p, categoria: "Riesgo moderado" });
const reg = (ced, id, curso, nrc, grupo = "G1") => ({ cedula: ced, curso_id: id, curso, nrc, grupo, calificable: true });
const fila = (filas, id) => filas.find((f) => f.curso_id === id);

test("repitentes: suman la probabilidad de perder de quienes cursan la materia", () => {
  const py = [proy("1", "AAA", "ALGEBRA", 0.2), proy("2", "AAA", "ALGEBRA", 0.5), proy("3", "AAA", "ALGEBRA", 0.9)];
  const rg = py.map((f, i) => reg(f.cedula, "AAA", "ALGEBRA", "10"));
  const [a] = proyectarCupos(py, rg);
  cerca(a.repitentes_esperados, 1.4);
  assert.equal(a.promovidos_esperados, 0);
  assert.equal(a.nuevos, 0);
  cerca(a.demanda_esperada, 1.4);
  assert.equal(a.matriculados_actuales, 3);
  assert.ok(a.demanda_min <= 1.4 && a.demanda_max >= 1.4);
  assert.equal(a.sin_prerrequisito, true);
});

test("la tasa de reinscripción reduce a los repitentes", () => {
  const py = [proy("1", "AAA", "ALGEBRA", 0), proy("2", "AAA", "ALGEBRA", 0)];
  const rg = py.map((f) => reg(f.cedula, "AAA", "ALGEBRA", "10"));
  const [a] = proyectarCupos(py, rg, [], { ...opcionesCuposPorDefecto(), tasa_repitentes: 0.5 });
  cerca(a.repitentes_esperados, 1);
});

test("promovidos: con dos prerrequisitos cursados se multiplican las probabilidades", () => {
  const py = [
    proy("1", "AAA", "FISICA I", 0.8), proy("1", "BBB", "LABORATORIO", 0.5),
    proy("2", "AAA", "FISICA I", 0.9),
    proy("3", "CCC", "FISICA II", 0.7), proy("3", "AAA", "FISICA I", 0.6),
  ];
  const rg = [reg("1", "AAA", "FISICA I", "1"), reg("1", "BBB", "LABORATORIO", "2"), reg("2", "AAA", "FISICA I", "1"), reg("3", "CCC", "FISICA II", "3"), reg("3", "AAA", "FISICA I", "1")];
  const malla = [{ de: "AAA", a: "CCC" }, { de: "BBB", a: "CCC" }];
  const c = fila(proyectarCupos(py, rg, malla), "CCC");
  // el 1 aporta 0,8 * 0,5; el 2 aporta 0,9; el 3 ya cursa CCC y solo cuenta como repitente (0,3)
  cerca(c.promovidos_esperados, 0.4 + 0.9);
  cerca(c.repitentes_esperados, 0.3);
  cerca(c.demanda_esperada, 1.6);
  assert.deepEqual(c.prerrequisitos.map((x) => x.curso_id).sort(), ["AAA", "BBB"]);
  assert.equal(c.sin_prerrequisito, false);
});

test("primer nivel recibe la admisión como nuevos y no se marca sin prerrequisito", () => {
  const py = [proy("1", "AAA", "ALGEBRA", 0.5)];
  const rg = [reg("1", "AAA", "ALGEBRA", "10")];
  const a = fila(proyectarCupos(py, rg, [], { ...opcionesCuposPorDefecto(), primer_nivel: ["AAA"], admision: 40 }), "AAA");
  assert.equal(a.nuevos, 40);
  cerca(a.demanda_esperada, 40.5);
  assert.ok(a.demanda_min >= 40 && a.demanda_max >= 41);
  assert.equal(a.sin_prerrequisito, false);
  assert.equal(a.primer_nivel, true);
});

test("nuevos manuales sobrescriben la admisión de esa materia", () => {
  const py = [proy("1", "AAA", "ALGEBRA", 1), proy("2", "BBB", "QUIMICA", 1)];
  const rg = [reg("1", "AAA", "ALGEBRA", "10"), reg("2", "BBB", "QUIMICA", "11")];
  const filas = proyectarCupos(py, rg, [], { ...opcionesCuposPorDefecto(), primer_nivel: ["AAA", "BBB"], admision: 40, nuevos: { AAA: 12 } });
  assert.equal(fila(filas, "AAA").nuevos, 12);
  assert.equal(fila(filas, "BBB").nuevos, 40);
  assert.equal(resumenCupos(filas).nuevos, 52);
});

test("los grupos S son prácticas del mismo estudiante: no suman demanda y se cuentan como paralelos", () => {
  const py = [proy("1", "AAA", "ALGEBRA", 0), proy("2", "AAA", "ALGEBRA", 0), proy("3", "AAA", "ALGEBRA", 0)];
  const rg = [
    ...py.map((f) => reg(f.cedula, "AAA", "ALGEBRA", "10", "G1")),
    reg("1", "AAA", "ALGEBRA", "20", "S1"), reg("2", "AAA", "ALGEBRA", "20", "S1"), reg("3", "AAA", "ALGEBRA", "21", "S2"),
  ];
  const a = proyectarCupos(py, rg)[0];
  assert.equal(a.matriculados_actuales, 3);
  cerca(a.demanda_esperada, 3);
  assert.equal(a.paralelos_teoria_actuales, 1);
  assert.equal(a.paralelos_practica_actuales, 2);
  assert.equal(a.capacidad_practica, 2); // la práctica más grande observada
  assert.ok(a.paralelos_practica >= 1);
});

test("capacidad por defecto: la sección más grande que dicta la carrera, con tope manual por materia", () => {
  // Teoría: AAA tiene dos secciones de 4 y 2; BBB una de 6. La mayor de la carrera es 6.
  const py = [];
  const rg = [];
  const alta = (ced, id, curso, nrc, p) => { py.push(proy(ced, id, curso, p)); rg.push(reg(ced, id, curso, nrc)); };
  for (let i = 0; i < 4; i++) alta(`a${i}`, "AAA", "ALGEBRA", "1", 0);
  for (let i = 4; i < 6; i++) alta(`a${i}`, "AAA", "ALGEBRA", "2", 0);
  for (let i = 0; i < 6; i++) alta(`b${i}`, "BBB", "QUIMICA", "3", 0);
  const filas = proyectarCupos(py, rg);
  assert.equal(fila(filas, "AAA").capacidad_teoria, 6);
  assert.equal(fila(filas, "AAA").paralelos_teoria, 1);
  assert.equal(fila(filas, "AAA").paralelos_teoria_actuales, 2);
  const manual = proyectarCupos(py, rg, [], { ...opcionesCuposPorDefecto(), capacidad_teoria: 3, capacidad: { BBB: { teoria: 2 } } });
  assert.equal(fila(manual, "AAA").paralelos_teoria, 2); // 6 / 3
  assert.equal(fila(manual, "BBB").paralelos_teoria, 3); // 6 / 2
});

test("un destino que no se dicta este ciclo se pasa en materiasExtra", () => {
  const py = [proy("1", "AAA", "CALCULO I", 0.75)];
  const rg = [reg("1", "AAA", "CALCULO I", "1")];
  const filas = proyectarCupos(py, rg, [{ de: "AAA", a: "ZZZ" }], opcionesCuposPorDefecto(), [{ curso_id: "ZZZ", curso: "CALCULO II" }]);
  const z = fila(filas, "ZZZ");
  cerca(z.promovidos_esperados, 0.75);
  assert.equal(z.matriculados_actuales, 0);
  assert.equal(z.paralelos_teoria_actuales, 0);
});

test("sugerirMalla enlaza I con II y II con III solo entre materias que existen", () => {
  const cat = [{ curso_id: "1", curso: "Física I" }, { curso_id: "2", curso: "FISICA II" }, { curso_id: "3", curso: "Cálculo I" }];
  assert.deepEqual(sugerirMalla(cat).map((s) => [s.de, s.a]), [["1", "2"]]);
});

test("calcularCupos agrega como extra los destinos y el primer nivel que no se dictan hoy, con su nombre", () => {
  const py = [proy("1", "AAA", "CALCULO I", 0.5)];
  const rg = [reg("1", "AAA", "CALCULO I", "1")];
  const antes = [reg("9", "ZZZ", "CALCULO II", "5")];
  const cfg = normalizarCfg({ malla: [{ de: "AAA", a: "ZZZ" }], primer_nivel: ["AAA", "NUEVA"], extras: [{ curso_id: "NUEVA", curso: "INTRODUCCION" }], admision: 10 });
  const { filas, resumen, materias } = calcularCupos({ proy: py, registros: rg, registrosTodos: [...rg, ...antes], cfg });
  assert.deepEqual(materias.map((m) => m.curso_id).sort(), ["AAA", "NUEVA", "ZZZ"]);
  assert.equal(fila(filas, "ZZZ").curso, "CALCULO II");
  assert.equal(fila(filas, "NUEVA").nuevos, 10);
  assert.equal(fila(filas, "AAA").prerrequisitos.length, 0);
  assert.equal(fila(filas, "ZZZ").prerrequisitos[0].curso, "CALCULO I");
  assert.equal(resumen.nuevos, 20);
});

test("normalizarCfg descarta basura y mantiene lo válido", () => {
  const c = normalizarCfg({ malla: [{ de: "A", a: "B" }, { de: "A", a: "B" }, { de: "C", a: "C" }, null], admision: "abc", nuevos: { A: "5", B: "x" }, capacidad: { A: { teoria: "30" } }, tasa_repitentes: 5, tasa_promovidos: 0.8 });
  assert.deepEqual(c.malla, [{ de: "A", a: "B" }]);
  assert.equal(c.admision, 0);
  assert.deepEqual(c.nuevos, { A: 5 });
  assert.deepEqual(c.capacidad, { A: { teoria: 30, practica: null } });
  assert.equal(c.tasa_repitentes, 1);
  assert.equal(c.tasa_promovidos, 0.8);
  assert.deepEqual(normalizarCfg(null), normalizarCfg(undefined));
});

test("la malla se exporta e importa por curso_id o por nombre", () => {
  const mat = [{ curso_id: "AAA", curso: "FÍSICA I" }, { curso_id: "BBB", curso: "FÍSICA II" }, { curso_id: "CCC", curso: "CÁLCULO, INTEGRAL" }];
  const ida = leerMallaCsv(crearMallaCsv([{ de: "AAA", a: "BBB" }]), mat);
  assert.deepEqual(ida.pares, [{ de: "AAA", a: "BBB" }]);
  const nombres = leerMallaCsv("prerrequisito;siguiente\r\nfisica i;Fisica II\r\n\"cálculo, integral\";AAA\r\nXXX;AAA\r\nAAA;AAA\r\nfisica i;fisica ii\r\n", mat);
  assert.deepEqual(nombres.pares, [{ de: "AAA", a: "BBB" }, { de: "CCC", a: "AAA" }]);
  assert.equal(nombres.errores.length, 2);
  assert.equal(nombres.repetidos, 1);
});

test("el respaldo incluye Cupos y los respaldos antiguos siguen leyéndose", () => {
  const cupos = { ambiental: { malla: [{ de: "A", a: "B" }], admision: 40 } };
  const conCupos = leerRespaldo(crearRespaldo([{ id: "209901", tipo: "actual", registros: [] }], null, cupos));
  assert.deepEqual(conCupos.cupos, cupos);
  const antiguo = JSON.stringify({ formato: "rendimiento-ambiental", version: 1, periodos: [{ id: "209901", tipo: "actual", registros: [] }], parametros: null });
  assert.deepEqual(leerRespaldo(antiguo).cupos, {});
});

test("el catálogo ignora no calificables al elegir materias y cuenta estudiantes únicos", () => {
  const rg = [reg("1", "AAA", "ALGEBRA", "1"), reg("1", "AAA", "ALGEBRA", "2", "S1"), { cedula: "2", curso_id: "TTT", curso: "TESIS", nrc: "9", grupo: "G1", calificable: false }];
  const cat = catalogoMaterias(rg);
  assert.equal(cat.get("AAA").estudiantes.size, 1);
  assert.equal(cat.get("TTT").calificable, false);
});
