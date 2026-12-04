"""
Lector de CSV de NOVA (separador ';', decimales con coma) y de la plantilla simple propia:
    cedula;estudiante;curso;nrc;grupo;docente;periodo;AI;EI;AII;EF     (notas /100)
"""
from __future__ import annotations

import io
import re
import unicodedata
from typing import List

import numpy as np
import pandas as pd

from .base import (COMP, Lectura, a_numero, completar_componentes, finalizar,
                   limpiar_docente, separar_estudiante)

PLANTILLA_COLUMNAS = ["cedula", "estudiante", "curso", "nrc", "grupo", "docente", "periodo", "AI", "EI", "AII", "EF"]


def plantilla_csv() -> bytes:
    """Plantilla vacía (con una fila de ejemplo comentada no incluida) para descargar."""
    return (";".join(PLANTILLA_COLUMNAS) + "\r\n").encode("utf-8-sig")


def _clave(texto: str) -> str:
    """Normaliza un encabezado: sin tildes, minúsculas, solo alfanumérico."""
    t = unicodedata.normalize("NFKD", str(texto))
    t = "".join(c for c in t if not unicodedata.combining(c)).lower()
    return re.sub(r"[^a-z0-9]", "", t)


# clave normalizada -> campo interno
_MAPA = {
    "periodo": "periodo", "programa": "programa", "idcurso": "curso_id", "curso": "curso",
    "nrc": "nrc", "grupo": "grupo", "escalificable": "calificable", "docente": "docente",
    "identificacionestudiante": "cedula", "identificacion": "cedula", "cedula": "cedula",
    "estudiante": "estudiante", "notafinal": "nota_reportada", "estado": "estado",
    "aprovechamientoi100": "AI100", "aprovechamientoi25": "AI25",
    "exameninterciclo100": "EI100", "exameninterciclo20": "EI20",
    "aprovechamientoii100": "AII100", "aprovechamientoii25": "AII25",
    "examenfinal100": "EF100", "examenfinal30": "EF30",
    # plantilla propia
    "ai": "AI100", "ei": "EI100", "aii": "AII100", "ef": "EF100",
}


def _decodificar(datos: bytes) -> tuple[str, str]:
    for enc in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return datos.decode(enc), enc
        except UnicodeDecodeError:
            continue
    return datos.decode("latin-1", errors="replace"), "latin-1"


def _separador(texto: str) -> str:
    primera = texto.lstrip("﻿").splitlines()[0] if texto.strip() else ""
    cuentas = {s: primera.count(s) for s in (";", ",", "\t", "|")}
    return max(cuentas, key=cuentas.get) if max(cuentas.values()) > 0 else ";"


def leer_csv(fuente, nombre: str = "") -> Lectura:
    """Lee un CSV (bytes, ruta o archivo) y devuelve el esquema normalizado."""
    avisos: List[str] = []
    if isinstance(fuente, (bytes, bytearray)):
        datos = bytes(fuente)
    elif hasattr(fuente, "read"):
        datos = fuente.read()
        if isinstance(datos, str):
            datos = datos.encode("utf-8")
    else:
        with open(fuente, "rb") as f:
            datos = f.read()
    texto, enc = _decodificar(datos)
    sep = _separador(texto)
    raw = pd.read_csv(io.StringIO(texto), sep=sep, dtype=str, keep_default_na=False, quotechar='"',
                      skipinitialspace=True)
    # mapear encabezados
    ren, vistos = {}, set()
    for col in raw.columns:
        k = _clave(col)
        if k == "":
            continue
        campo = _MAPA.get(k)
        if campo and campo not in vistos:
            ren[col] = campo
            vistos.add(campo)
    d = raw.rename(columns=ren)
    ignoradas = [c for c in raw.columns if c not in ren and _clave(c) not in ("", "tipocalificacion", "observacion")]
    if ignoradas:
        avisos.append("Columnas no reconocidas (ignoradas): " + ", ".join(map(str, ignoradas)))
    for obligatoria in ("cedula", "nrc"):
        if obligatoria not in d.columns:
            raise ValueError(f"Falta la columna obligatoria '{obligatoria}' en {nombre or 'el CSV'}.")
    if "estudiante" not in d.columns:
        raise ValueError("Falta la columna 'estudiante'.")

    def col(nombre_col, defecto=""):
        return d[nombre_col] if nombre_col in d.columns else pd.Series([defecto] * len(d), index=d.index)

    est = col("estudiante").map(separar_estudiante)
    out = pd.DataFrame({
        "periodo": col("periodo"),
        "programa": col("programa"),
        "curso_id": col("curso_id"),
        "curso": col("curso"),
        "nrc": col("nrc").str.strip().str.replace(r"\.0$", "", regex=True),
        "grupo": col("grupo"),
        "docente": col("docente").map(limpiar_docente),
        "cedula": col("cedula").str.strip(),
        "estudiante": est.map(lambda x: x[0]),
        "codigo": est.map(lambda x: x[1]),
        "estado": col("estado"),
    })
    cal = col("calificable", "SI").astype(str).str.strip().str.upper()
    out["calificable"] = ~cal.isin(["NO", "N", "FALSE", "0"])
    out["nota_reportada"] = col("nota_reportada").map(a_numero)

    comps = []
    for i in d.index:
        c100 = {k: a_numero(d.at[i, k + "100"]) if (k + "100") in d.columns else np.nan for k in COMP}
        pond = {k: a_numero(d.at[i, k + s]) if (k + s) in d.columns else None
                for k, s in (("AI", "25"), ("EI", "20"), ("AII", "25"), ("EF", "30"))}
        comps.append(completar_componentes(c100, pond))
    out = pd.concat([out, pd.DataFrame(comps, index=d.index)], axis=1)

    # filas sin cédula o sin nrc
    malas = (out["cedula"] == "") | (out["nrc"] == "")
    if malas.any():
        avisos.append(f"{int(malas.sum())} fila(s) sin cédula o NRC fueron omitidas.")
        out = out[~malas]
    if (out["curso_id"] == "").all():
        out["curso_id"] = out["curso"]
    if (out["periodo"] == "").any():
        avisos.append("Hay filas sin periodo; se asignó 'Sin periodo'. Edita el CSV si quieres indicarlo.")
        out.loc[out["periodo"] == "", "periodo"] = "Sin periodo"
    fuera = out[COMP].stack()
    if ((fuera < 0) | (fuera > 100)).any():
        avisos.append("Hay notas fuera del rango 0-100; revísalas.")
    dup = out.duplicated(["periodo", "nrc", "cedula"]).sum()
    if dup:
        avisos.append(f"{int(dup)} fila(s) repetidas (periodo, NRC, cédula); al guardar se conserva la última.")
    df = finalizar(out)
    info = {"codificacion": enc, "separador": sep, "filas": len(df),
            "cursos": int(df[["periodo", "nrc"]].drop_duplicates().shape[0]) if len(df) else 0}
    return Lectura(df=df, nombre=nombre, advertencias=avisos, info=info)
