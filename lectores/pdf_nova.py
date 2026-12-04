"""
Lector de PDF "Calificaciones con pesos por grupo" exportado de NOVA.

No se asignan números por posición en la fila: cada número se asigna a la columna
cuyo encabezado ("/100", "/25", "/100", "/20", "/100", "/25", "/100", "/30", "Final")
tiene el borde derecho (x1) más cercano, porque las cifras están alineadas a la derecha.
Se verifica contra un parseo alterno por texto plano (conteo de filas por curso).
"""
from __future__ import annotations

import re
from typing import List, Optional

import numpy as np
import pandas as pd
import pdfplumber

from .base import Lectura, completar_componentes, finalizar, limpiar_docente, separar_estudiante, COMP

# orden de las columnas numéricas del encabezado
_ORDEN_COLS = ["AI100", "AI25", "EI100", "EI20", "AII100", "AII25", "EF100", "EF30"]
_RE_NUM = re.compile(r"^-?\d+(?:\.\d+)?$")
_RE_CED = re.compile(r"^\d{6,13}$")
_RE_COD = re.compile(r"^-?C\d+$")
_RE_CURSO = re.compile(r"^Curso:\s*(\S+)\s+(.*?)\s+NRC:\s*(\S+)\s+Grupo:\s*(.*)$")
_RE_DOC = re.compile(r"^Docente:\s*(.*?)\s*Es Calificable:\s*(\w+)")
_RE_FILA_TEXTO = re.compile(r"^\d+\s+.+?\s+\d{6,13}\s+.+?-\s*C\d+")
_TOL_X = 16.0   # distancia máxima (px) entre el x1 de un número y el de su encabezado


def _lineas(words: list, tol: float = 3.0) -> List[List[dict]]:
    """Agrupa palabras en líneas por coordenada 'top'."""
    words = sorted(words, key=lambda w: (w["top"], w["x0"]))
    lineas: List[List[dict]] = []
    top_ref = None
    for w in words:
        if top_ref is None or abs(w["top"] - top_ref) > tol:
            lineas.append([w])
            top_ref = w["top"]
        else:
            lineas[-1].append(w)
    return [sorted(l, key=lambda w: w["x0"]) for l in lineas]


def _texto(linea: List[dict]) -> str:
    return " ".join(w["text"] for w in linea)


def _parse_columnas(linea: List[dict]) -> Optional[dict]:
    """Lee la fila '/100 /25 /100 /20 /100 /25 /100 /30 Final' y devuelve {col: x1}."""
    sl = [w for w in linea if w["text"].startswith("/")]
    fin = [w for w in linea if w["text"] == "Final"]
    if not sl and not fin:
        return None
    cols = {}
    if len(sl) == len(_ORDEN_COLS):
        for nombre, w in zip(_ORDEN_COLS, sl):
            cols[nombre] = w["x1"]
    elif sl:
        cols["_incompleto"] = True
    if fin:
        cols["NF"] = fin[-1]["x1"]
    return cols


def _parse_fila(linea: List[dict]) -> Optional[dict]:
    """Interpreta una fila de estudiante; None si la línea no lo es."""
    if len(linea) < 5 or not linea[0]["text"].isdigit():
        return None
    idx_ced = next((i for i, w in enumerate(linea) if i >= 2 and _RE_CED.match(w["text"])), None)
    if idx_ced is None:
        return None
    idx_cod = next((i for i in range(idx_ced + 1, len(linea)) if _RE_COD.match(linea[i]["text"])), None)
    if idx_cod is None:
        return None
    nombre_txt = " ".join(w["text"] for w in linea[idx_ced + 1: idx_cod + 1])
    resto = linea[idx_cod + 1:]
    nums = [w for w in resto if _RE_NUM.match(w["text"])]
    estado = " ".join(w["text"] for w in resto if not _RE_NUM.match(w["text"]))
    nombre, codigo = separar_estudiante(nombre_txt.replace("-C", "- C"))
    return {
        "orden": int(linea[0]["text"]),
        "programa": " ".join(w["text"] for w in linea[1:idx_ced]),
        "cedula": linea[idx_ced]["text"],
        "estudiante": nombre, "codigo": codigo,
        "nums": nums, "estado": estado.strip(),
    }


def _asignar(nums: List[dict], cols: dict, avisos: List[str], ctx: str) -> dict:
    """Asigna cada número a la columna con x1 más cercano."""
    vals = {}
    for w in nums:
        mejor, dist = None, 1e9
        for nombre, x1 in cols.items():
            if nombre.startswith("_"):
                continue
            d = abs(w["x1"] - x1)
            if d < dist:
                mejor, dist = nombre, d
        if mejor is None or dist > _TOL_X:
            avisos.append(f"{ctx}: número {w['text']} sin columna reconocible (x1={w['x1']:.0f}).")
            continue
        if mejor in vals:
            avisos.append(f"{ctx}: dos números en la columna {mejor}.")
        vals[mejor] = float(w["text"])
    return vals


def leer_pdf(fuente, nombre: str = "", validar: bool = True) -> Lectura:
    """Lee un PDF de NOVA (ruta o archivo en memoria) y devuelve el esquema normalizado."""
    avisos: List[str] = []
    filas: List[dict] = []
    periodo = ""
    curso: Optional[dict] = None
    cols: Optional[dict] = None
    conteo_texto = {}      # (nrc, grupo) -> filas según texto plano
    total_texto = 0
    cur_alt = None         # curso vigente en el parseo alterno (continua entre paginas)

    with pdfplumber.open(fuente) as pdf:
        for npag, page in enumerate(pdf.pages, start=1):
            words = page.extract_words(keep_blank_chars=False, use_text_flow=False)
            cols_pag = None
            for linea in _lineas(words):
                t = _texto(linea)
                if t.startswith("Periodo:"):
                    periodo = t.split(":", 1)[1].strip()
                    continue
                m = _RE_CURSO.match(t)
                if m:
                    curso = {"curso_id": m.group(1), "curso": m.group(2).strip(), "nrc": m.group(3),
                             "grupo": m.group(4).strip(), "docente": "", "calificable": True}
                    continue
                if t.startswith("Curso:"):
                    avisos.append(f"Pág. {npag}: línea de curso no reconocida: {t[:80]}")
                    continue
                m = _RE_DOC.match(t)
                if m and curso is not None:
                    curso["docente"] = limpiar_docente(m.group(1))
                    curso["calificable"] = m.group(2).upper().startswith("S")
                    continue
                if t.startswith("#") and "Programa" in t:
                    cols_pag = {"_esperando": True}
                    continue
                if cols_pag is not None and cols_pag.get("_esperando"):
                    c = _parse_columnas(linea)
                    if c is not None:
                        if c.get("_incompleto"):
                            # curso con esquema distinto (p. ej. "Asignaturas Prácticas"): sin AI/EI/AII/EF
                            if curso is not None:
                                curso["esquema_distinto"] = True
                            cols = {"NF": c["NF"]} if "NF" in c else cols
                        else:
                            cols = c
                        cols_pag = None
                        continue
                    cols_pag = None
                fila = _parse_fila(linea)
                if fila is None:
                    continue
                if curso is None:
                    avisos.append(f"Pág. {npag}: fila sin curso previo ({fila['estudiante']}); omitida.")
                    continue
                ctx = f"Pág. {npag}, NRC {curso['nrc']}, {fila['estudiante']}"
                vals = {}
                estandar = curso["calificable"] and not curso.get("esquema_distinto")
                if estandar:
                    if cols is None:
                        avisos.append(f"{ctx}: sin encabezado de columnas; fila omitida.")
                        continue
                    vals = _asignar(fila["nums"], cols, avisos, ctx)
                else:
                    if fila["nums"]:
                        vals["NF"] = float(fila["nums"][-1]["text"])
                c100 = {k: vals.get(k + "100", np.nan) for k in COMP}
                pond = {k: vals.get(k + s) for k, s in (("AI", "25"), ("EI", "20"), ("AII", "25"), ("EF", "30"))}
                comp = completar_componentes(c100, pond)
                meta = {k: v for k, v in curso.items() if k != "esquema_distinto"}
                meta["calificable"] = estandar
                filas.append({
                    "periodo": periodo, "programa": fila["programa"], **meta,
                    "cedula": fila["cedula"], "estudiante": fila["estudiante"], "codigo": fila["codigo"],
                    **comp, "nota_reportada": vals.get("NF", np.nan), "estado": fila["estado"],
                })
            if validar:
                # parseo alterno por texto plano (solo cuenta filas por curso)
                for l in (page.extract_text() or "").splitlines():
                    mm = _RE_CURSO.match(l.strip())
                    if mm:
                        cur_alt = (mm.group(3), mm.group(4).strip())
                    elif _RE_FILA_TEXTO.match(l.strip()) and cur_alt is not None:
                        conteo_texto[cur_alt] = conteo_texto.get(cur_alt, 0) + 1
                        total_texto += 1

    df = finalizar(pd.DataFrame(filas)) if filas else finalizar(pd.DataFrame(columns=["periodo"]))
    info = {"paginas": npag if "npag" in locals() else 0, "filas": len(df),
            "cursos": int(df[["periodo", "nrc"]].drop_duplicates().shape[0]) if len(df) else 0,
            "calificables": int(df.loc[df["calificable"], ["periodo", "nrc"]].drop_duplicates().shape[0]) if len(df) else 0,
            "filas_texto_plano": total_texto}
    if validar:
        mios = df.groupby(["nrc", "grupo"]).size().to_dict() if len(df) else {}
        if total_texto != len(df):
            avisos.append(f"Verificación: el parseo por texto plano encontró {total_texto} filas y el lector {len(df)}.")
        for k in set(mios) | set(conteo_texto):
            if mios.get(k, 0) != conteo_texto.get(k, 0):
                avisos.append(f"Verificación: curso NRC {k[0]} grupo {k[1]}: lector={mios.get(k, 0)}, texto plano={conteo_texto.get(k, 0)}.")
    if len(df) == 0:
        avisos.append("No se encontraron filas de estudiantes en el PDF.")
    if not periodo:
        avisos.append("No se encontró el periodo en el PDF.")
    return Lectura(df=df, nombre=nombre, advertencias=avisos, info=info)
