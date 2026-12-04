"""Pestaña 3: detalle por curso."""
from __future__ import annotations

import numpy as np
import pandas as pd
import plotly.graph_objects as go
import streamlit as st

from logica.proyeccion import COLOR_CATEGORIA, EN_PELIGRO, poisson_binomial, resumen_cursos

from .comun import Contexto, figura_layout, formatos_estandar, num, pct, pct100, renombrar, sin_datos, tabla_estilo


def render(ctx: Contexto) -> None:
    proy = ctx.proy
    if proy.empty:
        sin_datos()
        return
    cursos = (proy[["nrc", "curso", "grupo", "docente"]].drop_duplicates("nrc").sort_values(["curso", "grupo"]))
    etiquetas = {f"{r.curso} · {r.grupo} · NRC {r.nrc} · {r.docente}": r.nrc for r in cursos.itertuples()}
    elegido = st.selectbox("Curso (NRC)", list(etiquetas), key="pc_curso")
    nrc = etiquetas[elegido]
    g = proy[proy["nrc"] == nrc].copy()
    rc = resumen_cursos(g)
    if rc.empty:
        st.info("Este curso aún no tiene notas registradas.")
        return
    r = rc.iloc[0]
    st.caption(f"Docente: **{r['docente']}** · Componentes registrados: "
               f"{g['componentes_registrados'].iloc[0] or 'ninguno'} · peso restante: {num(g['peso_restante'].iloc[0], 0)} puntos")
    k = st.columns(5)
    k[0].metric("Estudiantes", int(r["n"]))
    k[1].metric("Promedio actual", pct100(r["promedio_actual"]))
    k[2].metric("Promedio proyectado (/100)", num(r["promedio_proyectado"]))
    k[3].metric("Aprobados esperados", num(r["aprobados_esperados"], 1),
                help="Intervalo 90 %")
    k[3].caption(f"Intervalo 90 %: {int(r['aprobados_min_90'])} – {int(r['aprobados_max_90'])}")
    k[4].metric("En peligro", int(r["en_peligro"]))

    g = g[g["categoria"] != "Sin notas"].sort_values("prob_aprobar")
    t = g.assign(rango=g.apply(lambda x: f"{num(x['proy_baja'])} – {num(x['proy_alta'])}", axis=1))
    tabla = renombrar(t[["estudiante", "categoria", "acumulado", "necesita_pct_restante", "proyeccion", "rango",
                         "prob_aprobar", "faltan_notas"]]).rename(columns={"rango": "Proyección [baja – alta]"})
    st.dataframe(tabla_estilo(tabla, formatos=formatos_estandar()), width="stretch", hide_index=True,
                 height=min(700, 38 * len(tabla) + 40))

    # gráfico por estudiante
    d = g.sort_values("acumulado", ascending=True)
    fig = go.Figure()
    fig.add_bar(y=d["estudiante"], x=d["acumulado"], orientation="h", name="Acumulado",
                marker_color=[COLOR_CATEGORIA[c] for c in d["categoria"]], opacity=0.55,
                hovertemplate="%{y}<br>Acumulado: %{x:.1f}<extra></extra>")
    fig.add_trace(go.Scatter(
        y=d["estudiante"], x=d["proyeccion"], mode="markers", name="Proyección (± 1σ)",
        marker=dict(symbol="diamond", size=9, color="#3b82f6"),
        error_x=dict(type="data", symmetric=False, array=(d["proy_alta"] - d["proyeccion"]).clip(lower=0),
                     arrayminus=(d["proyeccion"] - d["proy_baja"]).clip(lower=0), color="#3b82f6", thickness=1.4),
        customdata=np.stack([d["prob_aprobar"] * 100, d["categoria"]], axis=-1),
        hovertemplate="%{y}<br>Proyección: %{x:.1f}<br>Prob. aprobar: %{customdata[0]:.0f} %<br>%{customdata[1]}<extra></extra>"))
    fig.add_vline(x=ctx.umbral, line_dash="dash", line_color="#dc2626",
                  annotation_text=f"Umbral {num(ctx.umbral, 0)}", annotation_position="top")
    fig.update_layout(title="Acumulado y proyección por estudiante (color = categoría)",
                      xaxis=dict(title="Nota (/100)", range=[0, 105]), yaxis=dict(title="", tickfont=dict(size=11)),
                      legend=dict(orientation="h", y=1.08))
    st.plotly_chart(figura_layout(fig, alto=max(380, 24 * len(d) + 150)), width="stretch")

    # distribución del número de aprobados
    p = g["prob_aprobar"].to_numpy(dtype=float)
    dist = poisson_binomial(p)
    lo, hi = int(r["aprobados_min_90"]), int(r["aprobados_max_90"])
    cols = ["#2563eb" if lo <= i <= hi else "#9ca3af" for i in range(len(dist))]
    fig2 = go.Figure(go.Bar(x=list(range(len(dist))), y=dist * 100, marker_color=cols,
                            hovertemplate="%{x} aprobados: %{y:.1f} %<extra></extra>"))
    fig2.update_layout(title=f"Distribución del número de aprobados (azul = intervalo 90 %: {lo}–{hi})",
                       xaxis_title="Número de aprobados", yaxis_title="Probabilidad (%)")
    st.plotly_chart(figura_layout(fig2, alto=320), width="stretch")
