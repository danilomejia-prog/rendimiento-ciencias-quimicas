"""
Lógica de proyección de notas y riesgo académico.

Esquema de evaluación (Universidad / reporte NOVA, "4 Aporte"):
    Aprovechamiento I   /25  (tipo "aprov")
    Examen Interciclo   /20  (tipo "examen")
    Aprovechamiento II  /25  (tipo "aprov")
    Examen Final        /30  (tipo "examen")

Entrada: DataFrame normalizado, una fila por estudiante-curso, con columnas
    periodo, programa, curso_id, curso, nrc, grupo, calificable (bool),
    docente, cedula, estudiante, codigo,
    AI, EI, AII, EF          -> notas sobre 100 (float o NaN si no hay nota)
    nota_reportada, estado   -> opcionales

Idea del modelo
---------------
1. Por curso (NRC) se decide qué componentes ya están "registrados": los que
   tiene al menos la mitad de los estudiantes. Lo demás está pendiente.
2. Nota acumulada = suma de puntos de los componentes registrados (un vacío en
   un componente registrado cuenta como 0 y se marca).
3. Para cada componente pendiente se estima el porcentaje esperado con
   regresión a la media: mu = media_curso + k * (rendimiento_estudiante - media_curso),
   usando el rendimiento del mismo tipo (aprovechamiento con aprovechamiento,
   examen con examen). k (0..1) es la "fiabilidad": con k=1 se asume que el
   estudiante repite exactamente su rendimiento, con k=0 que rinde como la media.
   Si hay histórico completo, k y la desviación se calibran con datos reales.
4. Incertidumbre: desviación residual por componente, combinada con correlación
   rho entre componentes pendientes. P(aprobar) = P(Normal(proyección, sigma) >= umbral).
5. Por curso, el número de aprobados es una suma de Bernoulli independientes
   (Poisson-binomial): se calcula la distribución exacta para dar un intervalo.
"""
from __future__ import annotations

from dataclasses import dataclass, field, asdict
from math import erf, sqrt
from typing import Dict, List, Optional

import numpy as np
import pandas as pd

# ----------------------------------------------------------------------------
# Configuración
# ----------------------------------------------------------------------------

COMPONENTES: List[dict] = [
    {"key": "AI", "nombre": "Aprovechamiento I", "peso": 25.0, "tipo": "aprov"},
    {"key": "EI", "nombre": "Examen Interciclo", "peso": 20.0, "tipo": "examen"},
    {"key": "AII", "nombre": "Aprovechamiento II", "peso": 25.0, "tipo": "aprov"},
    {"key": "EF", "nombre": "Examen Final", "peso": 30.0, "tipo": "examen"},
]
COMP_KEYS = [c["key"] for c in COMPONENTES]
PESO = {c["key"]: c["peso"] for c in COMPONENTES}
TIPO = {c["key"]: c["tipo"] for c in COMPONENTES}
NOMBRE = {c["key"]: c["nombre"] for c in COMPONENTES}

# Orden de severidad de las categorías de riesgo (de peor a mejor)
CATEGORIAS = [
    "Sin posibilidad",
    "Crítico",
    "Riesgo alto",
    "Riesgo moderado",
    "Bajo riesgo",
    "Aprobado asegurado",
    "Sin notas",
]
COLOR_CATEGORIA = {
    "Sin posibilidad": "#7f1d1d",
    "Crítico": "#dc2626",
    "Riesgo alto": "#f97316",
    "Riesgo moderado": "#eab308",
    "Bajo riesgo": "#22c55e",
    "Aprobado asegurado": "#15803d",
    "Sin notas": "#9ca3af",
}
EN_PELIGRO = {"Sin posibilidad", "Crítico", "Riesgo alto"}


@dataclass
class Parametros:
    umbral: float = 60.0            # nota mínima para aprobar (/100)
    k: Dict[str, float] = field(default_factory=lambda: {"aprov": 0.6, "examen": 0.6})
    sigma_min: float = 8.0          # piso de la desviación residual (puntos %)
    sigma_max: float = 25.0         # techo de la desviación residual (puntos %)
    sigma_fija: Dict[str, Optional[float]] = field(
        default_factory=lambda: {"aprov": None, "examen": None}
    )                               # si se calibra con histórico, se fija aquí
    rho: float = 0.5                # correlación entre componentes pendientes
    min_fraccion_registrado: float = 0.5
    # cortes de probabilidad para categorías
    corte_bajo: float = 0.80
    corte_moderado: float = 0.50
    corte_alto: float = 0.20
    # Regla de la facultad: con 27 puntos o menos de 45 al interciclo (AI /25 + EI /20,
    # el 60 %) el estudiante está en más riesgo de perder: mínimo "Riesgo alto".
    regla_interciclo: bool = True
    umbral_interciclo: float = 27.0
    fuente: str = "valores por defecto"

    def to_dict(self) -> dict:
        return asdict(self)


# ----------------------------------------------------------------------------
# Utilidades
# ----------------------------------------------------------------------------

def _phi(z: float) -> float:
    """CDF normal estándar."""
    return 0.5 * (1.0 + erf(z / sqrt(2.0)))


def _media_ponderada(valores: List[float], pesos: List[float]) -> float:
    if not valores:
        return float("nan")
    v = np.asarray(valores, dtype=float)
    w = np.asarray(pesos, dtype=float)
    return float((v * w).sum() / w.sum())


def componentes_registrados(curso_df: pd.DataFrame, frac: float = 0.5) -> List[str]:
    """Componentes que tiene al menos `frac` de los estudiantes del curso."""
    n = len(curso_df)
    if n == 0:
        return []
    return [c for c in COMP_KEYS if c in curso_df and curso_df[c].notna().sum() / n >= frac]


def poisson_binomial(probs: np.ndarray) -> np.ndarray:
    """Distribución exacta del número de éxitos de Bernoulli independientes."""
    dist = np.zeros(len(probs) + 1)
    dist[0] = 1.0
    for p in probs:
        dist[1:] = dist[1:] * (1 - p) + dist[:-1] * p
        dist[0] *= (1 - p)
    return dist


def _cuantil_discreto(dist: np.ndarray, q: float) -> int:
    return int(np.searchsorted(np.cumsum(dist), q - 1e-12))


# ----------------------------------------------------------------------------
# Categorización
# ----------------------------------------------------------------------------

def categorizar(prob: float, acumulado: float, necesita: float, peso_restante: float,
                tiene_notas: bool, par: Parametros) -> str:
    if not tiene_notas:
        return "Sin notas"
    if necesita <= 0:
        return "Aprobado asegurado"
    if necesita > peso_restante + 1e-9:
        return "Sin posibilidad"
    if prob >= par.corte_bajo:
        return "Bajo riesgo"
    if prob >= par.corte_moderado:
        return "Riesgo moderado"
    if prob >= par.corte_alto:
        return "Riesgo alto"
    return "Crítico"


def aplicar_regla_interciclo(cat: str, alerta: bool) -> str:
    """Sube la categoría hasta "Riesgo alto" si era mejor (nunca la mejora)."""
    if not alerta or cat == "Sin notas":
        return cat
    return "Riesgo alto" if CATEGORIAS.index(cat) > CATEGORIAS.index("Riesgo alto") else cat


# ----------------------------------------------------------------------------
# Proyección por curso
# ----------------------------------------------------------------------------

def _stats_tipo(curso_df: pd.DataFrame, registrados: List[str]) -> Dict[str, dict]:
    """Media y desviación del curso por tipo de componente (sobre 100)."""
    out = {}
    for tipo in ("aprov", "examen"):
        cols = [c for c in registrados if TIPO[c] == tipo]
        if cols:
            w = np.array([PESO[c] for c in cols])
            vals = curso_df[cols].fillna(0).to_numpy(dtype=float)
            rend = (vals * w).sum(axis=1) / w.sum()
            out[tipo] = {"media": float(np.mean(rend)), "sd": float(np.std(rend, ddof=1)) if len(rend) > 1 else 15.0}
    # tipo global (fallback cuando falta un tipo)
    if registrados:
        w = np.array([PESO[c] for c in registrados])
        vals = curso_df[registrados].fillna(0).to_numpy(dtype=float)
        rend = (vals * w).sum(axis=1) / w.sum()
        out["global"] = {"media": float(np.mean(rend)), "sd": float(np.std(rend, ddof=1)) if len(rend) > 1 else 15.0}
    return out


def proyectar_curso(curso_df: pd.DataFrame, par: Parametros) -> pd.DataFrame:
    """Devuelve una fila por estudiante con proyección, probabilidad y categoría."""
    df = curso_df.copy()
    registrados = componentes_registrados(df, par.min_fraccion_registrado)
    pendientes = [c for c in COMP_KEYS if c not in registrados]
    peso_eval = sum(PESO[c] for c in registrados)
    peso_rest = 100.0 - peso_eval
    stats = _stats_tipo(df, registrados)

    filas = []
    for _, r in df.iterrows():
        faltantes = [c for c in registrados if pd.isna(r.get(c))]
        tiene_notas = bool(registrados) and len(faltantes) < len(registrados)
        acum = sum((0.0 if pd.isna(r.get(c)) else float(r[c])) * PESO[c] / 100 for c in registrados)
        rend_actual = acum / peso_eval * 100 if peso_eval > 0 else float("nan")
        necesita = par.umbral - acum

        # rendimiento del estudiante por tipo
        rend_tipo = {}
        for tipo in ("aprov", "examen"):
            cols = [c for c in registrados if TIPO[c] == tipo]
            if cols:
                rend_tipo[tipo] = _media_ponderada(
                    [0.0 if pd.isna(r.get(c)) else float(r[c]) for c in cols], [PESO[c] for c in cols])

        # proyección de cada pendiente
        mu_pts, sig_pts, detalle = 0.0, [], {}
        for c in pendientes:
            tipo = TIPO[c]
            base = tipo if tipo in rend_tipo and tipo in stats else "global"
            if base == "global" and "global" not in stats:
                mu_pct, sd_pct = 60.0, 20.0  # sin información alguna
            else:
                s = rend_tipo.get(base, rend_actual)
                m = stats[base]["media"]
                k = par.k.get(tipo, 0.6)
                mu_pct = m + k * (s - m)
                sd_fija = par.sigma_fija.get(tipo)
                sd_pct = sd_fija if sd_fija else stats[base]["sd"] * sqrt(max(1 - k * k, 0.0))
                sd_pct = float(np.clip(sd_pct, par.sigma_min, par.sigma_max))
            mu_pct = float(np.clip(mu_pct, 0, 100))
            detalle[c] = mu_pct
            mu_pts += mu_pct * PESO[c] / 100
            sig_pts.append(sd_pct * PESO[c] / 100)

        proy = acum + mu_pts
        if sig_pts:
            s = np.array(sig_pts)
            var = (s ** 2).sum() + par.rho * ((s.sum() ** 2) - (s ** 2).sum())
            sigma = float(sqrt(var))
        else:
            sigma = 0.0

        # probabilidad de aprobar, respetando cotas duras
        if necesita <= 0:
            prob = 1.0
        elif necesita > peso_rest + 1e-9:
            prob = 0.0
        elif sigma == 0:
            prob = 1.0 if proy >= par.umbral else 0.0
        else:
            # Normal truncada a [acum, acum+peso_rest] (la nota no puede salir de ese rango)
            lo, hi = acum, acum + peso_rest
            a, b = _phi((lo - proy) / sigma), _phi((hi - proy) / sigma)
            u = _phi((par.umbral - proy) / sigma)
            prob = float(np.clip((b - u) / (b - a), 0, 1)) if b - a > 1e-12 else float(proy >= par.umbral)

        req_pct = necesita / peso_rest * 100 if peso_rest > 0 else float("nan")
        cat_modelo = categorizar(prob, acum, necesita, peso_rest, tiene_notas, par)
        etapa_inter = "AI" in registrados and "EI" in registrados and "EF" not in registrados
        pts_inter = None
        if etapa_inter:
            pts_inter = sum((0.0 if pd.isna(r.get(c)) else float(r[c])) * PESO[c] / 100 for c in ("AI", "EI"))
        alerta = bool(par.regla_interciclo and tiene_notas and pts_inter is not None
                      and pts_inter <= par.umbral_interciclo + 1e-9)
        cat = aplicar_regla_interciclo(cat_modelo, alerta)
        filas.append({
            "acumulado": round(acum, 2),
            "peso_evaluado": peso_eval,
            "peso_restante": peso_rest,
            "rendimiento_actual": round(rend_actual, 1) if peso_eval > 0 else np.nan,
            "necesita_puntos": round(max(necesita, 0), 2),
            "necesita_pct_restante": round(req_pct, 1) if peso_rest > 0 else np.nan,
            "proyeccion": round(float(np.clip(proy, 0, 100)), 2),
            "proy_baja": round(float(np.clip(proy - sigma, acum, acum + peso_rest)), 2),
            "proy_alta": round(float(np.clip(proy + sigma, acum, acum + peso_rest)), 2),
            "sigma": round(sigma, 2),
            "prob_aprobar": round(prob, 3),
            "categoria": cat,
            "categoria_modelo": cat_modelo,
            "puntos_interciclo": round(pts_inter, 2) if pts_inter is not None else np.nan,
            "alerta_interciclo": alerta,
            "faltan_notas": ", ".join(NOMBRE[c] for c in faltantes),
            "componentes_registrados": ", ".join(registrados),
            **{f"esperado_{c}": round(v, 1) for c, v in detalle.items()},
        })
    res = pd.concat([df.reset_index(drop=True), pd.DataFrame(filas)], axis=1)
    return res


def proyectar(df: pd.DataFrame, par: Optional[Parametros] = None) -> pd.DataFrame:
    """Proyecta todos los cursos calificables. Agrupa por (periodo, nrc)."""
    par = par or Parametros()
    if "calificable" in df:
        df = df[df["calificable"].fillna(True).astype(bool)]
    partes = [proyectar_curso(g, par) for _, g in df.groupby(["periodo", "nrc"], sort=False)]
    if not partes:
        return df.assign(categoria=pd.Series(dtype=str))
    return pd.concat(partes, ignore_index=True)


# ----------------------------------------------------------------------------
# Resúmenes
# ----------------------------------------------------------------------------

def resumen_cursos(proy: pd.DataFrame) -> pd.DataFrame:
    filas = []
    for (periodo, nrc), g in proy.groupby(["periodo", "nrc"], sort=False):
        g = g[g["categoria"] != "Sin notas"]
        if g.empty:
            continue
        p = g["prob_aprobar"].to_numpy(dtype=float)
        dist = poisson_binomial(p)
        n = len(g)
        filas.append({
            "periodo": periodo, "nrc": nrc,
            "curso_id": g["curso_id"].iloc[0], "curso": g["curso"].iloc[0],
            "grupo": g["grupo"].iloc[0], "docente": g["docente"].iloc[0],
            "n": n,
            "promedio_actual": round(g["rendimiento_actual"].mean(), 1),
            "mediana_actual": round(g["rendimiento_actual"].median(), 1),
            "promedio_proyectado": round(g["proyeccion"].mean(), 1),
            "aprobados_esperados": round(p.sum(), 1),
            "aprobados_min_90": _cuantil_discreto(dist, 0.05),
            "aprobados_max_90": _cuantil_discreto(dist, 0.95),
            "reprobados_esperados": round(n - p.sum(), 1),
            "tasa_aprobacion_esperada": round(p.mean() * 100, 1),
            "en_peligro": int(g["categoria"].isin(EN_PELIGRO).sum()),
            "alertas_interciclo": int(g["alerta_interciclo"].sum()),
            **{f"n_{c}": int((g["categoria"] == c).sum()) for c in CATEGORIAS[:-1]},
        })
    return pd.DataFrame(filas)


def resumen_estudiantes(proy: pd.DataFrame) -> pd.DataFrame:
    """Una fila por estudiante: cuántas materias, cuántas en peligro, materias esperadas a perder."""
    g = proy[proy["categoria"] != "Sin notas"]
    if g.empty:
        return pd.DataFrame()

    def agg(x: pd.DataFrame) -> pd.Series:
        peligro = x[x["categoria"].isin(EN_PELIGRO)]
        return pd.Series({
            "estudiante": x["estudiante"].iloc[0],
            "codigo": x["codigo"].iloc[0] if "codigo" in x else "",
            "materias": len(x),
            "materias_en_peligro": len(peligro),
            "alertas_interciclo": int(x["alerta_interciclo"].sum()),
            "perdidas_esperadas": round(float((1 - x["prob_aprobar"]).sum()), 2),
            "prob_aprobar_todo": round(float(np.prod(x["prob_aprobar"])), 3),
            "rendimiento_promedio": round(float(x["rendimiento_actual"].mean()), 1),
            "peor_prob": round(float(x["prob_aprobar"].min()), 3),
            "materias_peligro_detalle": "; ".join(
                f"{r.curso} ({r.prob_aprobar:.0%})" for r in peligro.sort_values("prob_aprobar").itertuples()),
        })

    out = g.groupby(["periodo", "cedula"], sort=False).apply(agg, include_groups=False).reset_index()
    return out.sort_values(["materias_en_peligro", "perdidas_esperadas"], ascending=False)


def resumen_global(proy: pd.DataFrame) -> dict:
    g = proy[proy["categoria"] != "Sin notas"]
    p = g["prob_aprobar"].to_numpy(dtype=float)
    # Para miles de registros la Poisson-binomial exacta sigue siendo barata (O(n^2) ~ ok hasta ~5000)
    dist = poisson_binomial(p) if len(p) <= 6000 else None
    if dist is not None:
        lo, hi = _cuantil_discreto(dist, 0.05), _cuantil_discreto(dist, 0.95)
    else:
        sd = sqrt(float((p * (1 - p)).sum()))
        lo, hi = int(p.sum() - 1.645 * sd), int(p.sum() + 1.645 * sd)
    return {
        "registros": int(len(g)),
        "estudiantes": int(g["cedula"].nunique()),
        "cursos": int(g["nrc"].nunique()),
        "aprobaciones_esperadas": round(float(p.sum()), 1),
        "aprobaciones_min_90": lo,
        "aprobaciones_max_90": hi,
        "reprobaciones_esperadas": round(float(len(p) - p.sum()), 1),
        "tasa_aprobacion_esperada": round(float(p.mean() * 100), 1) if len(p) else float("nan"),
        "registros_en_peligro": int(g["categoria"].isin(EN_PELIGRO).sum()),
        "estudiantes_en_peligro": int(g.loc[g["categoria"].isin(EN_PELIGRO), "cedula"].nunique()),
        "alertas_interciclo": int(g["alerta_interciclo"].sum()),
        "estudiantes_alerta_interciclo": int(g.loc[g["alerta_interciclo"], "cedula"].nunique()),
        "por_categoria": g["categoria"].value_counts().reindex(CATEGORIAS[:-1], fill_value=0).to_dict(),
    }


# ----------------------------------------------------------------------------
# Simulador "qué pasa si"
# ----------------------------------------------------------------------------

def simular_estudiante(fila: pd.Series, notas_pendientes: Dict[str, float], umbral: float) -> dict:
    """Dada una fila proyectada y notas hipotéticas (/100) para los pendientes, nota final resultante."""
    registrados = [c for c in str(fila.get("componentes_registrados", "")).split(", ") if c]
    total = float(fila["acumulado"])
    for c in COMP_KEYS:
        if c not in registrados:
            total += float(notas_pendientes.get(c, 0.0)) * PESO[c] / 100
    return {"nota_final": round(total, 2), "aprueba": total >= umbral}


def escenarios(proy: pd.DataFrame, umbral: float) -> pd.DataFrame:
    """Cuántos aprueban en escenario pesimista (-1 sigma), base y optimista (+1 sigma)."""
    g = proy[proy["categoria"] != "Sin notas"]
    return pd.DataFrame({
        "escenario": ["Pesimista (−1σ)", "Base (proyección)", "Optimista (+1σ)"],
        "aprueban": [int((g["proy_baja"] >= umbral).sum()),
                     int((g["proyeccion"] >= umbral).sum()),
                     int((g["proy_alta"] >= umbral).sum())],
        "total": len(g),
    })


# ----------------------------------------------------------------------------
# Calibración con histórico (semestres completos)
# ----------------------------------------------------------------------------

def calibrar(historico: pd.DataFrame, base: Optional[Parametros] = None, min_n: int = 30) -> Parametros:
    """
    Con registros que tengan los 4 componentes, estima por tipo:
        rendimiento_2da_mitad = m + k * (rendimiento_1ra_mitad - m)
    donde AII se predice desde AI y EF desde EI, centrando en la media de cada curso.
    k = pendiente de la regresión (centrada por curso); sigma = desviación residual.
    Si no hay suficientes datos (< min_n), devuelve los parámetros base.
    """
    par = Parametros(**(base or Parametros()).to_dict())
    h = historico.dropna(subset=COMP_KEYS)
    if "calificable" in h:
        h = h[h["calificable"].fillna(True).astype(bool)]
    if len(h) < min_n:
        par.fuente = f"valores por defecto (histórico insuficiente: {len(h)} registros completos, se requieren {min_n})"
        return par

    fuentes = []
    for tipo, x_col, y_col in (("aprov", "AI", "AII"), ("examen", "EI", "EF")):
        d = h[["nrc", "periodo", x_col, y_col]].copy()
        d["x"] = d[x_col] - d.groupby(["periodo", "nrc"])[x_col].transform("mean")
        d["y"] = d[y_col] - d.groupby(["periodo", "nrc"])[y_col].transform("mean")
        vx = float((d["x"] ** 2).sum())
        if vx <= 1e-9:
            continue
        k = float((d["x"] * d["y"]).sum() / vx)
        k = float(np.clip(k, 0.0, 1.0))
        resid = d["y"] - k * d["x"]
        sd = float(np.sqrt((resid ** 2).sum() / max(len(d) - 2, 1)))
        par.k[tipo] = round(k, 3)
        par.sigma_fija[tipo] = round(float(np.clip(sd, par.sigma_min, par.sigma_max)), 2)
        fuentes.append(f"{tipo}: k={k:.2f}, σ={sd:.1f}")
    par.fuente = f"calibrado con {len(h)} registros históricos (" + "; ".join(fuentes) + ")"
    return par
