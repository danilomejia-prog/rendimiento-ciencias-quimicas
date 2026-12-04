"""Pestaña 5: ficha del estudiante y simulador."""
from __future__ import annotations

import plotly.express as px
import streamlit as st

from logica.proyeccion import CATEGORIAS, COLOR_CATEGORIA, COMP_KEYS, NOMBRE, PESO, simular_estudiante

from .comun import (Contexto, figura_layout, formatos_estandar, num, pct, renombrar, sin_datos, sin_tildes,
                    tabla_estilo)


def render(ctx: Contexto) -> None:
    proy = ctx.proy_todo if not ctx.proy_todo.empty else ctx.proy
    if proy.empty:
        sin_datos()
        return
    q = st.text_input("Buscar por nombre o cédula", key="fi_q", placeholder="Ej.: PEREZ o 0102030405")
    if not q.strip():
        st.info("Escribe parte del nombre o la cédula del estudiante.")
        return
    qn = sin_tildes(q)
    est = proy[["cedula", "estudiante"]].drop_duplicates()
    hit = est[est["estudiante"].map(sin_tildes).str.contains(qn, regex=False) | est["cedula"].str.contains(qn.strip(), regex=False)]
    if hit.empty:
        st.warning("Sin coincidencias.")
        return
    opciones = {f"{r.estudiante} ({r.cedula})": r.cedula for r in hit.sort_values("estudiante").itertuples()}
    if len(opciones) > 1:
        ced = opciones[st.selectbox(f"{len(opciones)} coincidencias", list(opciones), key="fi_sel")]
    else:
        ced = next(iter(opciones.values()))
    g = proy[proy["cedula"] == ced].sort_values("prob_aprobar")
    nombre = g["estudiante"].iloc[0]
    st.subheader(nombre)
    cod = g["codigo"].iloc[0]
    st.caption(f"Cédula {ced}" + (f" · Código {cod}" if cod else "") + f" · {len(g)} materia(s)")
    g_ok = g[g["categoria"] != "Sin notas"]
    if not g_ok.empty:
        k = st.columns(3)
        k[0].metric("Materias evaluadas", len(g_ok))
        k[1].metric("Pérdidas esperadas", num((1 - g_ok["prob_aprobar"]).sum(), 2))
        k[2].metric("Materias en peligro", int(g_ok["categoria"].isin(["Sin posibilidad", "Crítico", "Riesgo alto"]).sum()))

    cols = ["curso", "nrc", "docente", "AI", "EI", "AII", "EF", "acumulado", "necesita_pct_restante", "proyeccion",
            "prob_aprobar", "categoria", "faltan_notas"]
    tabla = renombrar(g[cols])
    st.dataframe(tabla_estilo(tabla, formatos=formatos_estandar()), width="stretch", hide_index=True)

    if not g_ok.empty:
        d = g_ok.assign(prob=g_ok["prob_aprobar"] * 100)
        fig = px.bar(d, x="prob", y="curso", orientation="h", color="categoria", color_discrete_map=COLOR_CATEGORIA,
                     category_orders={"categoria": CATEGORIAS}, hover_data={"nrc": True, "prob": ":.0f"},
                     labels={"prob": "Probabilidad de aprobar (%)", "curso": "", "categoria": "Categoría"},
                     title="Probabilidad de aprobar por materia")
        fig.update_layout(xaxis_range=[0, 100])
        st.plotly_chart(figura_layout(fig, alto=max(260, 45 * len(d) + 130)), width="stretch")

        st.subheader("Simulador: ¿qué nota necesita?")
        st.caption("Mueve los controles para ver la nota final con notas hipotéticas en los componentes que faltan.")
        for r in g_ok.itertuples():
            fila = g_ok.loc[r.Index]
            reg = [c for c in str(fila["componentes_registrados"]).split(", ") if c]
            pend = [c for c in COMP_KEYS if c not in reg]
            with st.expander(f"{r.curso} — acumulado {num(r.acumulado, 2)}, prob. {pct(r.prob_aprobar)} · {r.categoria}"):
                if not pend:
                    st.write("Este curso ya tiene todos los componentes registrados.")
                    sim = simular_estudiante(fila, {}, ctx.umbral)
                else:
                    cs = st.columns(len(pend))
                    hip = {}
                    for col, comp in zip(cs, pend):
                        esperado = float(fila.get(f"esperado_{comp}", 60.0))
                        hip[comp] = col.slider(f"{NOMBRE[comp]} (peso {num(PESO[comp], 0)})", 0, 100,
                                               int(round(esperado)), key=f"sim_{ced}_{r.nrc}_{comp}")
                    sim = simular_estudiante(fila, hip, ctx.umbral)
                msg = f"Nota final resultante: **{num(sim['nota_final'], 2)}** / 100 (umbral {num(ctx.umbral, 0)})"
                (st.success if sim["aprueba"] else st.error)(msg + (" — aprueba" if sim["aprueba"] else " — no aprueba"))
                if pend and fila["necesita_pct_restante"] == fila["necesita_pct_restante"]:
                    st.caption(f"Necesita en promedio {num(fila['necesita_pct_restante'])} % en lo que resta.")
