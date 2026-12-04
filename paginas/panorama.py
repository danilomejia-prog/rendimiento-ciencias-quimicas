"""Pestaña 2: panorama general."""
from __future__ import annotations

import numpy as np
import pandas as pd
import plotly.express as px
import plotly.graph_objects as go
import streamlit as st

from logica.proyeccion import CATEGORIAS, COLOR_CATEGORIA, escenarios, resumen_cursos, resumen_global

from .comun import Contexto, figura_layout, num, pct100, sin_datos


def render(ctx: Contexto) -> None:
    proy = ctx.proy
    g_ok = proy[proy["categoria"] != "Sin notas"] if not proy.empty else proy
    if g_ok.empty:
        sin_datos()
        return
    g = resumen_global(proy)

    c = st.columns(5)
    c[0].metric("Estudiantes", g["estudiantes"])
    c[1].metric("Cursos", g["cursos"])
    c[2].metric("Aprobaciones esperadas", num(g["aprobaciones_esperadas"], 0),
                help=f"Intervalo 90 %: {g['aprobaciones_min_90']} – {g['aprobaciones_max_90']} de {g['registros']} registros.")
    c[2].caption(f"Intervalo 90 %: {g['aprobaciones_min_90']} – {g['aprobaciones_max_90']}")
    c[3].metric("Tasa de aprobación esperada", pct100(g["tasa_aprobacion_esperada"]))
    c[4].metric("Estudiantes en peligro", g["estudiantes_en_peligro"],
                help=f"{g['registros_en_peligro']} registros estudiante-curso en peligro.")
    c[4].caption(f"{g['registros_en_peligro']} registros en peligro")

    f1 = st.columns(2)
    with f1[0]:
        pc = pd.Series(g["por_categoria"]).reindex(CATEGORIAS[:-1]).reset_index()
        pc.columns = ["Categoría", "Registros"]
        fig = px.pie(pc, names="Categoría", values="Registros", hole=0.55, color="Categoría",
                     color_discrete_map=COLOR_CATEGORIA, category_orders={"Categoría": CATEGORIAS},
                     title="Registros por categoría de riesgo")
        fig.update_traces(sort=False, textinfo="value+percent")
        st.plotly_chart(figura_layout(fig), width="stretch")
    with f1[1]:
        fig = px.histogram(g_ok, x="rendimiento_actual", nbins=20, title="Rendimiento actual (% de lo evaluado)",
                           labels={"rendimiento_actual": "Rendimiento actual (%)"},
                           color_discrete_sequence=["#2563eb"])
        fig.add_vline(x=ctx.umbral, line_dash="dash", line_color="#dc2626",
                      annotation_text=f"Umbral {num(ctx.umbral, 0)}", annotation_position="top")
        fig.update_layout(yaxis_title="Registros", bargap=0.05)
        st.plotly_chart(figura_layout(fig), width="stretch")

    f2 = st.columns(2)
    with f2[0]:
        esc = escenarios(proy, ctx.umbral)
        esc["tasa"] = esc["aprueban"] / esc["total"] * 100
        fig = px.bar(esc, x="escenario", y="aprueban", text="aprueban", title="Aprobaciones por escenario",
                     color="escenario", color_discrete_sequence=["#f97316", "#2563eb", "#16a34a"])
        fig.update_layout(showlegend=False, xaxis_title="", yaxis_title=f"Registros que aprueban (de {int(esc['total'].iloc[0])})")
        st.plotly_chart(figura_layout(fig), width="stretch")
    with f2[1]:
        sc = g_ok.dropna(subset=["AI", "EI"])
        if sc.empty:
            st.info("No hay estudiantes con Aprovechamiento I y Examen Interciclo.")
        else:
            fig = px.scatter(sc, x="AI", y="EI", color="categoria", color_discrete_map=COLOR_CATEGORIA,
                             category_orders={"categoria": CATEGORIAS}, hover_name="estudiante",
                             hover_data={"curso": True, "AI": ":.1f", "EI": ":.1f", "categoria": False},
                             labels={"AI": "Aprovechamiento I (/100)", "EI": "Examen Interciclo (/100)",
                                     "categoria": "Categoría"},
                             title="Aprovechamiento I vs Examen Interciclo")
            fig.update_traces(marker=dict(size=7, opacity=0.8))
            st.plotly_chart(figura_layout(fig), width="stretch")

    rc = resumen_cursos(proy)
    if not rc.empty:
        rc = rc.sort_values("tasa_aprobacion_esperada")
        rc["etiqueta"] = rc["curso"].str.slice(0, 38) + " · NRC " + rc["nrc"].astype(str)
        rc["pct_peligro"] = rc["en_peligro"] / rc["n"] * 100
        rc["err_mas"] = (rc["aprobados_max_90"] / rc["n"] * 100 - rc["tasa_aprobacion_esperada"]).clip(lower=0)
        rc["err_menos"] = (rc["tasa_aprobacion_esperada"] - rc["aprobados_min_90"] / rc["n"] * 100).clip(lower=0)
        fig = go.Figure(go.Bar(
            x=rc["tasa_aprobacion_esperada"], y=rc["etiqueta"], orientation="h",
            marker=dict(color=rc["pct_peligro"], colorscale="YlOrRd", cmin=0, cmax=max(60, rc["pct_peligro"].max()),
                        colorbar=dict(title="% en<br>peligro")),
            error_x=dict(type="data", symmetric=False, array=rc["err_mas"], arrayminus=rc["err_menos"], thickness=1.2),
            customdata=np.stack([rc["n"], rc["aprobados_esperados"], rc["aprobados_min_90"],
                                 rc["aprobados_max_90"], rc["pct_peligro"], rc["docente"]], axis=-1),
            hovertemplate="<b>%{y}</b><br>Tasa esperada: %{x:.1f} %<br>Estudiantes: %{customdata[0]}<br>"
                          "Aprobados esperados: %{customdata[1]} (%{customdata[2]}–%{customdata[3]})<br>"
                          "En peligro: %{customdata[4]:.0f} %<br>Docente: %{customdata[5]}<extra></extra>"))
        fig.update_layout(title="Tasa de aprobación esperada por curso (barra de error: intervalo 90 %, mín–máx)",
                          xaxis=dict(title="Tasa de aprobación esperada (%)", range=[0, 105]), yaxis_title="")
        st.plotly_chart(figura_layout(fig, alto=max(380, 22 * len(rc) + 140)), width="stretch")
