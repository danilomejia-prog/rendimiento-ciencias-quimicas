"""Pestaña 6: modelo y parámetros."""
from __future__ import annotations

import streamlit as st

from datos import almacen
from logica.proyeccion import COLOR_CATEGORIA, Parametros, calibrar

from .comun import Contexto, guardar_parametros, num

DEFINICIONES = {
    "Aprobado asegurado": "Ya reúne los puntos necesarios para el umbral; aunque saque 0 en lo que falta, aprueba.",
    "Bajo riesgo": "Probabilidad de aprobar igual o mayor al corte «bajo» (por defecto 80 %).",
    "Riesgo moderado": "Probabilidad entre el corte «moderado» y el «bajo» (50 %–80 %).",
    "Riesgo alto": "Probabilidad entre el corte «alto» y el «moderado» (20 %–50 %). Cuenta como «en peligro».",
    "Crítico": "Probabilidad menor al corte «alto» (< 20 %) pero todavía matemáticamente posible. «En peligro».",
    "Sin posibilidad": "Aun con 100 % en todo lo que falta no alcanza el umbral. «En peligro».",
    "Sin notas": "El estudiante no tiene ninguna nota en los componentes ya registrados del curso; no se proyecta.",
}


def _fijar(par: dict) -> None:
    st.session_state['par_base'] = par
    guardar_parametros(par)
    st.session_state.pop("flash_modelo", None)
    for k in [k for k in st.session_state if str(k).startswith('m_')]:
        del st.session_state[k]


def render(ctx: Contexto) -> None:
    base = Parametros(**st.session_state["par_base"])
    st.subheader("Parámetros del modelo")
    st.caption(f"Fuente actual: **{base.fuente}**")
    c1, c2, c3 = st.columns(3)
    with c1:
        k_aprov = st.slider("k aprovechamientos", 0.0, 1.0, float(base.k["aprov"]), 0.05, key="m_k_aprov",
                            help="Fiabilidad: 1 = repite exactamente su rendimiento; 0 = rinde como el promedio del curso.")
        k_exam = st.slider("k exámenes", 0.0, 1.0, float(base.k["examen"]), 0.05, key="m_k_exam")
        rho = st.slider("Correlación entre componentes pendientes (ρ)", 0.0, 1.0, float(base.rho), 0.05, key="m_rho")
    with c2:
        smin = st.number_input("σ mínima (puntos %)", 0.0, 50.0, float(base.sigma_min), 0.5, key="m_smin")
        smax = st.number_input("σ máxima (puntos %)", 1.0, 60.0, float(base.sigma_max), 0.5, key="m_smax")
        frac = st.slider("Fracción mínima para dar un componente por registrado", 0.1, 1.0,
                         float(base.min_fraccion_registrado), 0.05, key="m_frac")
    with c3:
        cb = st.slider("Corte «Bajo riesgo» (prob. ≥)", 0.5, 0.99, float(base.corte_bajo), 0.01, key="m_cb")
        cm = st.slider("Corte «Riesgo moderado» (prob. ≥)", 0.2, 0.9, float(base.corte_moderado), 0.01, key="m_cm")
        ca = st.slider("Corte «Riesgo alto» (prob. ≥)", 0.01, 0.6, float(base.corte_alto), 0.01, key="m_ca")

    b1, b2, b3 = st.columns(3)
    if b1.button("Aplicar parámetros", type="primary"):
        if not (ca < cm < cb):
            st.error("Los cortes deben cumplir: alto < moderado < bajo.")
        elif smin > smax:
            st.error("σ mínima no puede superar a σ máxima.")
        else:
            nuevo = Parametros(**st.session_state["par_base"])
            nuevo.k = {"aprov": k_aprov, "examen": k_exam}
            nuevo.rho, nuevo.sigma_min, nuevo.sigma_max = rho, smin, smax
            nuevo.min_fraccion_registrado = frac
            nuevo.corte_bajo, nuevo.corte_moderado, nuevo.corte_alto = cb, cm, ca
            nuevo.sigma_fija = {"aprov": None, "examen": None}   # edición manual anula la calibración
            nuevo.fuente = "ajuste manual"
            _fijar(nuevo.to_dict())
            st.rerun()
    if b2.button("Restablecer valores por defecto"):
        _fijar(Parametros().to_dict())
        st.rerun()

    st.divider()
    st.subheader("Calibrar con histórico")
    hist = almacen.periodos_historicos()
    if not hist:
        st.info("No hay periodos marcados como histórico. Guarda un semestre completo como «histórico» "
                "en la pestaña «Cargar notas» (o cambia el tipo en «Periodos guardados»).")
    else:
        st.write("Periodos históricos: " + "; ".join(hist))
        if b3.button("Calibrar con histórico"):
            h = almacen.cargar(hist)
            nuevo = calibrar(h, Parametros(**st.session_state["par_base"]))
            _fijar(nuevo.to_dict())
            st.session_state["flash_modelo"] = nuevo.fuente
            st.rerun()
    if st.session_state.get("flash_modelo"):
        st.success("Resultado de la calibración: " + st.session_state["flash_modelo"])
        p = Parametros(**st.session_state["par_base"])
        st.write(f"k aprovechamientos = **{num(p.k['aprov'], 2)}**, k exámenes = **{num(p.k['examen'], 2)}**, "
                 f"σ fija = {p.sigma_fija}")

    st.divider()
    st.subheader("Cómo se calcula")
    st.markdown("""
**Evaluación (reporte NOVA, «4 Aporte»):** Aprovechamiento I (25), Examen Interciclo (20), Aprovechamiento II (25) y Examen Final (30).

1. **Componentes registrados.** En cada curso se consideran «registrados» los componentes que tienen nota al menos la mitad de los estudiantes. El resto está pendiente.
2. **Acumulado.** Es la suma de los puntos ya obtenidos (nota/100 × peso). Si a un estudiante le falta un componente registrado, cuenta como 0 y se avisa en «Notas faltantes».
3. **Lo que necesita.** `umbral − acumulado`, expresado también como porcentaje promedio que debe sacar en lo que resta.
4. **Proyección de lo pendiente.** Para cada componente pendiente se estima el porcentaje esperado con *regresión a la media*:
   `esperado = media del curso + k × (rendimiento del estudiante − media del curso)`, comparando aprovechamientos con aprovechamientos y exámenes con exámenes. Con k = 1 se asume que repite su rendimiento; con k = 0, que rinde como el promedio.
5. **Incertidumbre.** Cada componente pendiente tiene una desviación (σ, acotada entre el mínimo y el máximo) y entre componentes se supone una correlación ρ. Se combinan en una desviación total.
6. **Probabilidad de aprobar.** Es la probabilidad de que la nota final supere el umbral, con una distribución normal limitada a lo posible (entre lo acumulado y lo acumulado más todo el peso restante).
7. **Número de aprobados.** Por curso (y en total) se suma la probabilidad de cada estudiante; el intervalo del 90 % sale de la distribución exacta de la suma de eventos independientes (Poisson-binomial).
8. **Escenarios.** Pesimista / base / optimista cuentan quién aprueba con la proyección −1σ, la proyección y +1σ.
9. **Calibración.** Con semestres históricos completos se estiman k y σ con datos reales (AI→AII y EI→EF, centrando por curso).

*Es una estimación estadística, no una predicción individual segura: úsala para priorizar apoyo, no para decisiones definitivas.*
""")
    st.subheader("Categorías")
    for cat, texto in DEFINICIONES.items():
        st.markdown(f"<span style='background:{COLOR_CATEGORIA[cat]};color:white;padding:2px 8px;border-radius:4px;"
                    f"font-weight:600'>{cat}</span> &nbsp;{texto}", unsafe_allow_html=True)
