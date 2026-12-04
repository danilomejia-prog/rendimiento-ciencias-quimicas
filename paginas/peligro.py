"""Pestaña 4: estudiantes en peligro."""
from __future__ import annotations

import streamlit as st

from logica.proyeccion import CATEGORIAS, EN_PELIGRO, resumen_estudiantes

from .comun import Contexto, excel_bytes, formatos_estandar, renombrar, sin_datos, tabla_estilo

COLS = ["estudiante", "cedula", "curso", "nrc", "docente", "categoria", "acumulado", "necesita_pct_restante",
        "proyeccion", "proy_baja", "proy_alta", "prob_aprobar", "faltan_notas"]


def render(ctx: Contexto) -> None:
    proy = ctx.proy
    if proy.empty:
        sin_datos()
        return
    base = proy[proy["categoria"] != "Sin notas"]
    c1, c2, c3 = st.columns(3)
    cats = c1.multiselect("Categorías", [c for c in CATEGORIAS if c != "Sin notas"],
                          default=[c for c in CATEGORIAS if c in EN_PELIGRO], key="pe_cat")
    cursos = c2.multiselect("Curso", sorted(base["curso"].unique()), key="pe_curso")
    docentes = c3.multiselect("Docente", sorted(base["docente"].unique()), key="pe_doc")

    f = base[base["categoria"].isin(cats)]
    if cursos:
        f = f[f["curso"].isin(cursos)]
    if docentes:
        f = f[f["docente"].isin(docentes)]
    f = f.sort_values(["prob_aprobar", "estudiante"])

    st.subheader(f"Registros estudiante-curso ({len(f)})")
    tabla = renombrar(f[COLS])
    st.dataframe(tabla_estilo(tabla, formatos=formatos_estandar()), width="stretch", hide_index=True,
                 height=min(600, 38 * len(tabla) + 40))

    est = resumen_estudiantes(base)
    if not est.empty:
        est = est[est["cedula"].isin(f["cedula"])] if (cursos or docentes or set(cats) != EN_PELIGRO) else est
        est = est.sort_values(["materias_en_peligro", "perdidas_esperadas"], ascending=False)
    st.subheader(f"Resumen por estudiante ({len(est)}) - más materias en peligro primero")
    est_vista = renombrar(est.drop(columns=["periodo"], errors="ignore")) if not est.empty else est
    if not est.empty:
        st.dataframe(tabla_estilo(est_vista, formatos=formatos_estandar()), width="stretch",
                     hide_index=True, height=min(600, 38 * len(est_vista) + 40))
    else:
        st.info("No hay estudiantes con los filtros actuales.")

    st.divider()
    d1, d2 = st.columns(2)
    d1.download_button("Descargar Excel (2 hojas)", excel_bytes({"Registros en peligro": tabla,
                                                                  "Estudiantes": est_vista}),
                       "estudiantes_en_peligro.xlsx",
                       "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    d2.download_button("Descargar CSV (registros)", tabla.to_csv(index=False, sep=";", decimal=",").encode("utf-8-sig"),
                       "estudiantes_en_peligro.csv", "text/csv")
    st.caption("Los archivos exportados contienen cédulas y notas: guárdalos solo en un lugar seguro.")
