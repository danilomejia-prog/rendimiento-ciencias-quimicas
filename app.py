"""Rendimiento académico - Ingeniería Ambiental. Ejecutar: python -m streamlit run app.py"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import streamlit as st  # noqa: E402

from datos import almacen  # noqa: E402
from logica.proyeccion import Parametros  # noqa: E402
from paginas import cargar, ficha, modelo, panorama, peligro, por_curso  # noqa: E402
from paginas.comun import Contexto, calcular, cargar_parametros  # noqa: E402

st.set_page_config(layout="wide", page_title="Rendimiento Ing. Ambiental", page_icon="🌿")
st.markdown("""
<style>
.block-container {padding-top: 2rem;}
[data-testid="stMetricValue"] {font-size: 1.7rem;}
</style>""", unsafe_allow_html=True)

if "par_base" not in st.session_state:
    st.session_state["par_base"] = cargar_parametros()

# ------------------------------------------------------------------ barra lateral
with st.sidebar:
    st.title("Rendimiento Ing. Ambiental")
    st.caption("Datos 100 % locales: nada sale de este equipo.")
    lp = almacen.listar_periodos()
    periodo = None
    if lp.empty:
        st.info("Aún no hay periodos. Ve a «Cargar notas».")
    else:
        orden = lp.sort_values(["tipo", "periodo"], ascending=[True, False])   # «actual» primero
        periodo = st.selectbox("Periodo a analizar", orden["periodo"].tolist(),
                               format_func=lambda p: f"{p}  [{lp.set_index('periodo').loc[p, 'tipo']}]")
    umbral = st.number_input("Umbral de aprobación (/100)", 0.0, 100.0,
                             float(st.session_state["par_base"].get("umbral", 60.0)), 0.5,
                             help="Nota mínima para aprobar. Se asume 60/100; confírmalo con el reglamento de tu universidad.")
    st.caption(f"Se aprueba con una nota final ≥ **{umbral:g}** sobre 100.")

par_dict = {**st.session_state["par_base"], "umbral": float(umbral)}
par = Parametros(**par_dict)

df = almacen.cargar([periodo]) if periodo else almacen.cargar([])
proy_todo = calcular(df, par_dict) if not df.empty else df.assign(categoria=[])

with st.sidebar:
    st.subheader("Filtros")
    proy = proy_todo
    filtros = False
    if not proy_todo.empty:
        progs = sorted(proy_todo["programa"].replace("", "—").unique())
        sel_prog = st.multiselect("Programa / nivel", progs)
        sel_curso = st.multiselect("Curso", sorted(proy_todo["curso"].unique()))
        sel_doc = st.multiselect("Docente", sorted(proy_todo["docente"].unique()))
        if sel_prog:
            proy = proy[proy["programa"].replace("", "—").isin(sel_prog)]
        if sel_curso:
            proy = proy[proy["curso"].isin(sel_curso)]
        if sel_doc:
            proy = proy[proy["docente"].isin(sel_doc)]
        filtros = bool(sel_prog or sel_curso or sel_doc)
    st.divider()
    st.subheader("Fuente de los parámetros")
    st.caption(par.fuente)

ctx = Contexto(periodo=periodo, umbral=float(umbral), par=par, df=df, proy=proy, proy_todo=proy_todo,
               hay_filtros=filtros)

tabs = st.tabs(["Cargar notas", "Panorama", "Por curso", "Estudiantes en peligro", "Ficha del estudiante",
                "Modelo y parámetros"])
for tab, modulo in zip(tabs, [cargar, panorama, por_curso, peligro, ficha, modelo]):
    with tab:
        modulo.render(ctx)
