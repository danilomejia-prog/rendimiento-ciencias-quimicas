"""Utilidades comunes de los lectores: esquema normalizado y resultado de lectura."""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import List, Optional

import numpy as np
import pandas as pd

COLUMNAS = [
    "periodo", "programa", "curso_id", "curso", "nrc", "grupo", "calificable", "docente",
    "cedula", "estudiante", "codigo", "AI", "EI", "AII", "EF", "nota_reportada", "estado",
]
PESOS = {"AI": 25.0, "EI": 20.0, "AII": 25.0, "EF": 30.0}
COMP = ["AI", "EI", "AII", "EF"]


@dataclass
class Lectura:
    """Resultado de leer un archivo."""
    df: pd.DataFrame
    nombre: str = ""
    advertencias: List[str] = field(default_factory=list)
    info: dict = field(default_factory=dict)


def vacio() -> pd.DataFrame:
    return pd.DataFrame(columns=COLUMNAS)


def a_numero(valor) -> float:
    """Convierte '73,00', '73.00', ' ' o None a float (NaN si no hay número)."""
    if valor is None:
        return np.nan
    if isinstance(valor, (int, float, np.integer, np.floating)):
        return float(valor)
    s = str(valor).strip().replace(" ", "")
    if s in ("", "-", "--", "nan", "NaN", "None"):
        return np.nan
    if "," in s and "." in s:          # 1.234,5 -> 1234.5
        s = s.replace(".", "").replace(",", ".")
    else:
        s = s.replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return np.nan


_RE_CODIGO = re.compile(r"^(.*?)\s*-\s*(C\d+)\s*$")


def separar_estudiante(texto: str) -> tuple[str, str]:
    """'APELLIDO NOMBRE - C000123' -> ('APELLIDO NOMBRE', 'C000123')."""
    t = re.sub(r"\s+", " ", str(texto or "")).strip()
    m = _RE_CODIGO.match(t)
    return (m.group(1).strip(), m.group(2)) if m else (t, "")


def limpiar_docente(texto: str) -> str:
    """'0102030405 - NOMBRE - C00000001' -> 'NOMBRE'."""
    t = re.sub(r"\s+", " ", str(texto or "")).strip()
    t = re.sub(r"^\d{6,13}\s*-\s*", "", t)
    t = re.sub(r"\s*-\s*C\d+\s*$", "", t)
    return t.strip()


def completar_componentes(c100: dict, ponderada: dict) -> dict:
    """Para cada componente: usa /100; si falta pero existe la ponderada, la deriva."""
    out = {}
    for k in COMP:
        v = c100.get(k, np.nan)
        if (v is None or pd.isna(v)) and ponderada.get(k) is not None and not pd.isna(ponderada.get(k)):
            v = ponderada[k] / PESOS[k] * 100.0
        out[k] = np.nan if v is None else float(v)
    return out


def finalizar(df: pd.DataFrame) -> pd.DataFrame:
    """Asegura columnas, tipos y orden del esquema normalizado."""
    for c in COLUMNAS:
        if c not in df.columns:
            df[c] = np.nan if c in COMP + ["nota_reportada"] else ""
    df = df[COLUMNAS].copy()
    for c in ["periodo", "programa", "curso_id", "curso", "nrc", "grupo", "docente",
              "cedula", "estudiante", "codigo", "estado"]:
        df[c] = df[c].fillna("").astype(str).str.strip()
    for c in COMP + ["nota_reportada"]:
        df[c] = pd.to_numeric(df[c], errors="coerce").astype(float)
    df["calificable"] = df["calificable"].fillna(True).astype(bool)
    return df.reset_index(drop=True)


def conteo_componentes(df: pd.DataFrame) -> dict:
    """Número de filas según cuántos de los 4 componentes tienen nota."""
    if df.empty:
        return {}
    n = df[COMP].notna().sum(axis=1)
    return {int(k): int(v) for k, v in n.value_counts().sort_index().items()}


def resumen_cursos_lectura(df: pd.DataFrame) -> pd.DataFrame:
    """Conteos por curso para la vista previa."""
    if df.empty:
        return pd.DataFrame(columns=["periodo", "nrc", "curso", "grupo", "docente", "calificable", "estudiantes"])
    g = df.groupby(["periodo", "nrc"], sort=False)
    out = g.agg(curso=("curso", "first"), grupo=("grupo", "first"), docente=("docente", "first"),
                calificable=("calificable", "first"), estudiantes=("cedula", "size"),
                con_AI=("AI", lambda s: int(s.notna().sum())), con_EI=("EI", lambda s: int(s.notna().sum())),
                con_AII=("AII", lambda s: int(s.notna().sum())), con_EF=("EF", lambda s: int(s.notna().sum())))
    return out.reset_index()
