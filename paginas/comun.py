"""Utilidades compartidas por las pestañas: formato en español, estilos, contexto."""
from __future__ import annotations

import io
import json
import re
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

import numpy as np
import pandas as pd
import streamlit as st

from logica.proyeccion import COLOR_CATEGORIA, CATEGORIAS, Parametros, proyectar

RAIZ = Path(__file__).resolve().parents[1]
def _archivo_parametros() -> Path:
    from datos import almacen
    return almacen.ruta_db().parent / "parametros.json"


@dataclass
class Contexto:
    periodo: Optional[str]
    umbral: float
    par: Parametros
    df: pd.DataFrame          # notas del periodo (sin filtrar)
    proy: pd.DataFrame        # proyección filtrada por la barra lateral
    proy_todo: pd.DataFrame   # proyección del periodo completo
    hay_filtros: bool = False


# ---------------------------------------------------------------- formato
def num(x, d: int = 1) -> str:
    if x is None or (isinstance(x, float) and np.isnan(x)):
        return "—"
    return f"{x:,.{d}f}".replace(",", " ").replace(".", ",")


def pct(x, d: int = 1) -> str:
    """x en escala 0-1 -> '76,3 %'."""
    if x is None or (isinstance(x, float) and np.isnan(x)):
        return "—"
    return num(x * 100, d) + " %"


def pct100(x, d: int = 1) -> str:
    """x ya en escala 0-100 -> '76,3 %'."""
    if x is None or (isinstance(x, float) and np.isnan(x)):
        return "—"
    return num(x, d) + " %"


def sin_tildes(t: str) -> str:
    t = unicodedata.normalize("NFKD", str(t))
    return "".join(c for c in t if not unicodedata.combining(c)).lower().strip()


def estilo_categoria(v) -> str:
    c = COLOR_CATEGORIA.get(v)
    if not c:
        return ""
    texto = "#111827" if v in ("Riesgo moderado",) else "white"
    return f"background-color:{c};color:{texto};font-weight:600"


def tabla_estilo(df: pd.DataFrame, cat_col: str = "Categoría", formatos: Optional[dict] = None):
    sty = df.style
    if cat_col in df.columns:
        sty = sty.map(estilo_categoria, subset=[cat_col])
    if formatos:
        sty = sty.format({k: v for k, v in formatos.items() if k in df.columns}, na_rep="—")
    return sty


ETIQUETAS = {
    "periodo": "Periodo", "programa": "Programa", "curso_id": "Código curso", "curso": "Curso", "nrc": "NRC",
    "grupo": "Grupo", "docente": "Docente", "cedula": "Cédula", "estudiante": "Estudiante", "codigo": "Código",
    "AI": "Aprov. I", "EI": "Ex. Interciclo", "AII": "Aprov. II", "EF": "Ex. Final",
    "acumulado": "Acumulado (/100)", "rendimiento_actual": "Rendimiento actual (%)",
    "necesita_puntos": "Necesita (puntos)", "necesita_pct_restante": "Necesita en lo que resta (%)",
    "proyeccion": "Proyección final", "proy_baja": "Proy. baja", "proy_alta": "Proy. alta",
    "prob_aprobar": "Prob. aprobar", "categoria": "Categoría", "faltan_notas": "Notas faltantes",
    "peso_restante": "Peso restante", "estado": "Estado",
    "materias": "Materias", "materias_en_peligro": "Materias en peligro", "perdidas_esperadas": "Pérdidas esperadas",
    "prob_aprobar_todo": "Prob. aprobar todas", "rendimiento_promedio": "Rendimiento promedio (%)",
    "peor_prob": "Peor probabilidad", "materias_peligro_detalle": "Materias en peligro (detalle)",
}


def renombrar(df: pd.DataFrame) -> pd.DataFrame:
    return df.rename(columns={k: v for k, v in ETIQUETAS.items() if k in df.columns})


def formatos_estandar() -> dict:
    p = lambda v: pct(v) if pd.notna(v) else "—"      # noqa: E731
    n1 = lambda v: num(v, 1)                          # noqa: E731
    n2 = lambda v: num(v, 2)                          # noqa: E731
    return {
        "Prob. aprobar": p, "Prob. aprobar todas": p, "Peor probabilidad": p,
        "Acumulado (/100)": n2, "Proyección final": n1, "Proy. baja": n1, "Proy. alta": n1,
        "Rendimiento actual (%)": n1, "Necesita (puntos)": n2, "Necesita en lo que resta (%)": n1,
        "Pérdidas esperadas": n2, "Rendimiento promedio (%)": n1,
        "Aprov. I": n1, "Ex. Interciclo": n1, "Aprov. II": n1, "Ex. Final": n1,
    }


def figura_layout(fig, alto: int = 380):
    fig.update_layout(height=alto, margin=dict(l=10, r=10, t=40, b=10), template="plotly_white",
                      font=dict(family="Segoe UI, sans-serif", size=13))
    return fig


# ---------------------------------------------------------------- parámetros
def cargar_parametros() -> dict:
    """Parámetros base persistentes en data/parametros.json (si existe)."""
    base = Parametros().to_dict()
    if _archivo_parametros().exists():
        try:
            guardado = json.loads(_archivo_parametros().read_text(encoding="utf-8"))
            base.update({k: v for k, v in guardado.items() if k in base})
        except Exception:
            pass
    return base


def guardar_parametros(par: dict) -> None:
    _archivo_parametros().parent.mkdir(parents=True, exist_ok=True)
    _archivo_parametros().write_text(json.dumps(par, ensure_ascii=False, indent=2), encoding="utf-8")


@st.cache_data(show_spinner="Calculando proyecciones…")
def calcular(df: pd.DataFrame, par_dict: dict) -> pd.DataFrame:
    """Proyección cacheada: la clave es el hash de los datos y los parámetros."""
    return proyectar(df, Parametros(**par_dict))


def excel_bytes(hojas: dict) -> bytes:
    buf = io.BytesIO()
    with pd.ExcelWriter(buf, engine="openpyxl") as xw:
        for nombre, d in hojas.items():
            d.to_excel(xw, sheet_name=nombre[:31], index=False)
            ws = xw.sheets[nombre[:31]]
            for i, c in enumerate(d.columns, start=1):
                ancho = max([len(str(c))] + [len(str(v)) for v in d[c].head(200)]) + 2
                ws.column_dimensions[ws.cell(row=1, column=i).column_letter].width = min(ancho, 60)
    return buf.getvalue()


def sin_datos(msg: str = "No hay notas cargadas para este periodo o filtro. Usa la pestaña «Cargar notas».") -> None:
    st.info(msg)
