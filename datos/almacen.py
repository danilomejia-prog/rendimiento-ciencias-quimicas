"""
Almacén local SQLite (data/notas.db). Todo queda en este equipo.
Se puede cambiar la ruta con la variable de entorno NOTAS_DB (útil para pruebas).
"""
from __future__ import annotations

import os
import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Iterable, Optional

import numpy as np
import pandas as pd

from lectores.base import COLUMNAS, finalizar

RAIZ = Path(__file__).resolve().parents[1]
RUTA_DEFECTO = RAIZ / "data" / "notas.db"
NUM = ["AI", "EI", "AII", "EF", "nota_reportada"]

_ESQUEMA = """
CREATE TABLE IF NOT EXISTS notas (
    periodo TEXT NOT NULL, programa TEXT, curso_id TEXT, curso TEXT, nrc TEXT NOT NULL, grupo TEXT,
    calificable INTEGER, docente TEXT, cedula TEXT NOT NULL, estudiante TEXT, codigo TEXT,
    AI REAL, EI REAL, AII REAL, EF REAL, nota_reportada REAL, estado TEXT,
    PRIMARY KEY (periodo, nrc, cedula)
);
CREATE TABLE IF NOT EXISTS periodos (
    periodo TEXT PRIMARY KEY,
    tipo TEXT NOT NULL DEFAULT 'actual' CHECK (tipo IN ('actual', 'histórico'))
);
"""
TIPOS = ("actual", "histórico")


def ruta_db() -> Path:
    return Path(os.environ.get("NOTAS_DB") or RUTA_DEFECTO)


def _conectar(ruta: Optional[Path] = None) -> sqlite3.Connection:
    ruta = Path(ruta) if ruta else ruta_db()
    ruta.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(str(ruta))
    con.executescript(_ESQUEMA)
    return con


def guardar(df: pd.DataFrame, tipo: str = "actual", ruta: Optional[Path] = None) -> int:
    """Upsert por (periodo, nrc, cedula). Marca los periodos del df como `tipo`. Devuelve filas escritas."""
    if tipo not in TIPOS:
        raise ValueError(f"tipo debe ser uno de {TIPOS}")
    if df is None or df.empty:
        return 0
    d = finalizar(df.copy())
    d = d.drop_duplicates(["periodo", "nrc", "cedula"], keep="last")
    d["calificable"] = d["calificable"].astype(int)
    filas = [tuple(None if (isinstance(v, float) and np.isnan(v)) else v for v in r)
             for r in d[COLUMNAS].itertuples(index=False, name=None)]
    cols = ", ".join(COLUMNAS)
    marcas = ", ".join("?" * len(COLUMNAS))
    sets = ", ".join(f"{c}=excluded.{c}" for c in COLUMNAS if c not in ("periodo", "nrc", "cedula"))
    with closing(_conectar(ruta)) as con, con:
        con.executemany(
            f"INSERT INTO notas ({cols}) VALUES ({marcas}) ON CONFLICT(periodo, nrc, cedula) DO UPDATE SET {sets}",
            filas)
        con.executemany(
            "INSERT INTO periodos (periodo, tipo) VALUES (?, ?) ON CONFLICT(periodo) DO UPDATE SET tipo=excluded.tipo",
            [(p, tipo) for p in d["periodo"].unique()])
    return len(filas)


def reemplazar_curso(periodo: str, nrc: str, df: pd.DataFrame, ruta: Optional[Path] = None) -> int:
    """Sustituye todas las filas de un curso (permite eliminar estudiantes en el registro manual)."""
    with closing(_conectar(ruta)) as con, con:
        con.execute("DELETE FROM notas WHERE periodo=? AND nrc=?", (periodo, str(nrc)))
    return guardar(df, tipo=tipo_periodo(periodo, ruta) or "actual", ruta=ruta)


def cargar(periodos: Optional[Iterable[str]] = None, ruta: Optional[Path] = None) -> pd.DataFrame:
    """Lee las notas (opcionalmente solo de ciertos periodos) en el esquema normalizado."""
    with closing(_conectar(ruta)) as con:
        sql, params = "SELECT * FROM notas", []
        if periodos is not None:
            periodos = list(periodos)
            if not periodos:
                return finalizar(pd.DataFrame(columns=COLUMNAS))
            sql += " WHERE periodo IN (%s)" % ",".join("?" * len(periodos))
            params = periodos
        df = pd.read_sql_query(sql + " ORDER BY periodo, curso, nrc, estudiante", con, params=params)
    if df.empty:
        return finalizar(pd.DataFrame(columns=COLUMNAS))
    df["calificable"] = df["calificable"].fillna(1).astype(bool)
    return finalizar(df)


def listar_periodos(ruta: Optional[Path] = None) -> pd.DataFrame:
    """Periodos guardados con su tipo y conteos."""
    with closing(_conectar(ruta)) as con:
        return pd.read_sql_query(
            """SELECT p.periodo, p.tipo, COUNT(n.cedula) AS registros,
                      COUNT(DISTINCT n.nrc) AS cursos, COUNT(DISTINCT n.cedula) AS estudiantes
               FROM periodos p LEFT JOIN notas n ON n.periodo = p.periodo
               GROUP BY p.periodo, p.tipo ORDER BY p.periodo DESC""", con)


def tipo_periodo(periodo: str, ruta: Optional[Path] = None) -> Optional[str]:
    with closing(_conectar(ruta)) as con:
        r = con.execute("SELECT tipo FROM periodos WHERE periodo=?", (periodo,)).fetchone()
    return r[0] if r else None


def marcar_periodo(periodo: str, tipo: str, ruta: Optional[Path] = None) -> None:
    if tipo not in TIPOS:
        raise ValueError(f"tipo debe ser uno de {TIPOS}")
    with closing(_conectar(ruta)) as con, con:
        con.execute("INSERT INTO periodos (periodo, tipo) VALUES (?, ?) "
                    "ON CONFLICT(periodo) DO UPDATE SET tipo=excluded.tipo", (periodo, tipo))


def periodos_historicos(ruta: Optional[Path] = None) -> list[str]:
    lp = listar_periodos(ruta)
    return lp.loc[lp["tipo"] == "histórico", "periodo"].tolist()


def borrar_periodo(periodo: str, ruta: Optional[Path] = None) -> int:
    with closing(_conectar(ruta)) as con, con:
        n = con.execute("DELETE FROM notas WHERE periodo=?", (periodo,)).rowcount
        con.execute("DELETE FROM periodos WHERE periodo=?", (periodo,))
    return n
