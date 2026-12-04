"""Lectores de archivos de notas (PDF y CSV de NOVA)."""
from __future__ import annotations

import io

from .base import Lectura, COLUMNAS, conteo_componentes, resumen_cursos_lectura
from .csv_nova import leer_csv, plantilla_csv
from .pdf_nova import leer_pdf


def leer_archivo(nombre: str, datos: bytes) -> Lectura:
    """Despacha según la extensión del archivo."""
    n = nombre.lower()
    if n.endswith(".pdf"):
        return leer_pdf(io.BytesIO(datos), nombre=nombre)
    if n.endswith((".csv", ".txt")):
        return leer_csv(datos, nombre=nombre)
    raise ValueError(f"Tipo de archivo no soportado: {nombre}")
