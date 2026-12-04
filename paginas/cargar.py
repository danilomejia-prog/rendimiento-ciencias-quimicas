"""Pestaña 1: cargar notas (PDF/CSV), registro manual y gestión de periodos."""
from __future__ import annotations

import numpy as np
import pandas as pd
import streamlit as st

from datos import almacen
from lectores import COLUMNAS, leer_archivo, plantilla_csv, resumen_cursos_lectura
from lectores.base import conteo_componentes

from .comun import Contexto


@st.cache_data(show_spinner="Leyendo archivo…")
def _leer(nombre: str, datos: bytes):
    return leer_archivo(nombre, datos)


def _flash() -> None:
    msg = st.session_state.pop("flash", None)
    if msg:
        st.success(msg)


def render(ctx: Contexto) -> None:
    _flash()
    sub = st.tabs(["Subir archivos", "Registro manual", "Periodos guardados"])
    with sub[0]:
        _subir()
    with sub[1]:
        _manual()
    with sub[2]:
        _periodos()


# ------------------------------------------------------------------ subir
def _subir() -> None:
    st.markdown("Sube uno o varios archivos exportados de NOVA (**PDF** «Calificaciones con pesos por grupo» "
                "o **CSV**), o la plantilla simple. Los archivos se procesan solo en este equipo.")
    st.download_button("Descargar plantilla CSV vacía", plantilla_csv(), "plantilla_notas.csv", "text/csv")
    archivos = st.file_uploader("Archivos de notas", type=["pdf", "csv", "txt"], accept_multiple_files=True,
                                key="subidas")
    if not archivos:
        return
    lecturas, errores = [], []
    for a in archivos:
        try:
            lecturas.append(_leer(a.name, a.getvalue()))
        except Exception as e:  # noqa: BLE001
            errores.append(f"{a.name}: {e}")
    for e in errores:
        st.error(e)
    if not lecturas:
        return

    for l in lecturas:
        with st.expander(f"{l.nombre} — {len(l.df)} filas, {l.info.get('cursos', 0)} cursos"
                         + (f", {len(l.advertencias)} advertencia(s)" if l.advertencias else ""),
                         expanded=bool(l.advertencias)):
            if l.advertencias:
                for w in l.advertencias:
                    st.warning(w)
            else:
                st.caption("Sin advertencias.")
            if l.info:
                st.caption("  ·  ".join(f"{k}: {v}" for k, v in l.info.items()))

    todo = pd.concat([l.df for l in lecturas], ignore_index=True)
    if todo.empty:
        st.warning("No se encontraron filas de estudiantes.")
        return
    todo = todo.drop_duplicates(["periodo", "nrc", "cedula"], keep="last")

    c1, c2, c3, c4 = st.columns(4)
    c1.metric("Filas (estudiante-curso)", len(todo))
    c2.metric("Cursos", todo[["periodo", "nrc"]].drop_duplicates().shape[0])
    c3.metric("Cursos calificables", todo.loc[todo["calificable"], ["periodo", "nrc"]].drop_duplicates().shape[0])
    c4.metric("Estudiantes distintos", todo["cedula"].nunique())
    cc = conteo_componentes(todo)
    st.caption("Filas según número de componentes con nota (de 4): " +
               ", ".join(f"{k}: {v}" for k, v in cc.items()))
    st.dataframe(resumen_cursos_lectura(todo).rename(columns={
        "periodo": "Periodo", "nrc": "NRC", "curso": "Curso", "grupo": "Grupo", "docente": "Docente",
        "calificable": "Calificable", "estudiantes": "Estudiantes"}), width="stretch", hide_index=True)

    periodos = sorted(todo["periodo"].unique())
    st.write("Periodos detectados: " + "; ".join(periodos))
    tipo = st.radio("Guardar como", ["actual", "histórico"], horizontal=True,
                    help="«Actual»: semestre en curso que se proyecta. «Histórico»: semestre completo (con las 4 notas) "
                         "que sirve para calibrar el modelo.")
    if st.button("Guardar en la base local", type="primary"):
        n = almacen.guardar(todo, tipo=tipo)
        st.session_state["flash"] = f"Se guardaron {n} registros en {len(periodos)} periodo(s) como «{tipo}»."
        st.rerun()


# ------------------------------------------------------------------ manual
def _manual() -> None:
    st.markdown("Elige un curso y edita o añade notas (0–100). Puedes añadir o borrar filas.")
    lp = almacen.listar_periodos()
    opciones = lp["periodo"].tolist() + ["➕ Nuevo periodo…"]
    sel = st.selectbox("Periodo", opciones, key="man_periodo")
    if sel == "➕ Nuevo periodo…":
        periodo = st.text_input("Nombre del nuevo periodo", key="man_periodo_nuevo").strip()
        tipo = st.radio("Tipo de periodo", ["actual", "histórico"], horizontal=True, key="man_tipo")
    else:
        periodo = sel
        tipo = almacen.tipo_periodo(periodo) or "actual"
    if not periodo:
        st.info("Indica el nombre del periodo.")
        return

    existentes = almacen.cargar([periodo]) if sel != "➕ Nuevo periodo…" else pd.DataFrame(columns=COLUMNAS)
    cursos = (existentes[["nrc", "curso", "grupo"]].drop_duplicates().sort_values("curso")
              if not existentes.empty else pd.DataFrame(columns=["nrc", "curso", "grupo"]))
    etiquetas = {f"{r.curso} · G{str(r.grupo).lstrip('G')} · NRC {r.nrc}": r.nrc for r in cursos.itertuples()}
    elegido = st.selectbox("Curso", list(etiquetas) + ["➕ Nuevo curso…"], key=f"man_curso_{periodo}")
    if elegido == "➕ Nuevo curso…":
        c1, c2, c3, c4 = st.columns(4)
        curso = c1.text_input("Nombre del curso", key="man_n_curso").strip()
        nrc = c2.text_input("NRC", key="man_n_nrc").strip()
        grupo = c3.text_input("Grupo", value="G1", key="man_n_grupo").strip()
        docente = c4.text_input("Docente", key="man_n_doc").strip().upper()
        base = pd.DataFrame(columns=["cedula", "estudiante", "AI", "EI", "AII", "EF"])
        if not curso or not nrc:
            st.info("Completa nombre del curso y NRC.")
            return
        meta = {"curso": curso, "nrc": nrc, "grupo": grupo, "docente": docente, "curso_id": curso, "programa": ""}
        nuevo = True
    else:
        nrc = etiquetas[elegido]
        sub = existentes[existentes["nrc"] == nrc]
        meta = {c: sub[c].iloc[0] for c in ["curso", "nrc", "grupo", "docente", "curso_id", "programa"]}
        base = sub[["cedula", "estudiante", "AI", "EI", "AII", "EF"]].reset_index(drop=True)
        nuevo = False

    editado = st.data_editor(
        base, num_rows="dynamic", width="stretch", hide_index=True, key=f"ed_{periodo}_{nrc}",
        column_config={
            "cedula": st.column_config.TextColumn("Cédula", required=True),
            "estudiante": st.column_config.TextColumn("Estudiante", required=True),
            **{k: st.column_config.NumberColumn(n, min_value=0.0, max_value=100.0, step=0.5, format="%.2f")
               for k, n in (("AI", "Aprov. I"), ("EI", "Ex. Interciclo"), ("AII", "Aprov. II"), ("EF", "Ex. Final"))},
        })
    if st.button("Guardar cambios del curso", type="primary", key="man_guardar"):
        e = editado.copy()
        e["cedula"] = e["cedula"].fillna("").astype(str).str.strip()
        e = e[e["cedula"] != ""]
        if e.empty:
            st.error("Agrega al menos un estudiante con cédula.")
            return
        if e["cedula"].duplicated().any():
            st.error("Hay cédulas repetidas en el curso.")
            return
        for k, v in meta.items():
            e[k] = v
        e["periodo"] = periodo
        e["calificable"] = True
        e["codigo"] = ""
        if not nuevo:
            cod = existentes[existentes["nrc"] == nrc].set_index("cedula")["codigo"].to_dict()
            e["codigo"] = e["cedula"].map(cod).fillna("")
        e["estado"] = ""
        e["nota_reportada"] = np.nan
        n = (almacen.guardar(e, tipo=tipo) if nuevo else almacen.reemplazar_curso(periodo, nrc, e))
        st.session_state["flash"] = f"Curso guardado: {n} estudiantes en NRC {nrc}."
        st.rerun()


# ------------------------------------------------------------------ periodos
def _periodos() -> None:
    lp = almacen.listar_periodos()
    if lp.empty:
        st.info("Aún no hay periodos guardados.")
        return
    st.dataframe(lp.rename(columns={"periodo": "Periodo", "tipo": "Tipo", "registros": "Registros",
                                    "cursos": "Cursos", "estudiantes": "Estudiantes"}),
                 width="stretch", hide_index=True)
    c1, c2 = st.columns(2)
    with c1:
        p = st.selectbox("Cambiar tipo del periodo", lp["periodo"], key="per_tipo_sel")
        nuevo_tipo = st.radio("Nuevo tipo", ["actual", "histórico"], horizontal=True, key="per_tipo_val")
        if st.button("Aplicar tipo"):
            almacen.marcar_periodo(p, nuevo_tipo)
            st.session_state["flash"] = f"Periodo «{p}» marcado como {nuevo_tipo}."
            st.rerun()
    with c2:
        b = st.selectbox("Borrar periodo", lp["periodo"], key="per_borrar_sel")
        ok = st.checkbox("Confirmo que quiero borrar todos los datos de este periodo", key="per_borrar_ok")
        if st.button("Borrar periodo", disabled=not ok):
            n = almacen.borrar_periodo(b)
            st.session_state["flash"] = f"Se borraron {n} registros del periodo «{b}»."
            st.rerun()
