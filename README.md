# Rendimiento académico – Ingeniería Ambiental

Herramienta para cargar notas exportadas de NOVA (PDF o CSV), ver estadísticas, proyecciones de aprobación y
estudiantes en peligro de perder. Nota mínima de aprobación: 60/100 (editable).

Hay dos versiones con la misma lógica de proyección:

| Versión | Carpeta | Cómo se usa |
| --- | --- | --- |
| **Web** (recomendada) | `web/` | Se abre desde GitHub Pages. Los archivos se leen dentro del navegador y las notas se guardan solo en ese navegador; nada se envía a ningún servidor. |
| Escritorio (Streamlit) | raíz | `pip install -r requirements.txt` y luego `.\iniciar.bat`. Guarda los datos en `data/notas.db`. |

## Privacidad
- Este repositorio es público y **no contiene datos de estudiantes**. `.gitignore` excluye PDF, CSV, Excel, `data/`
  y `tests_locales/` (pruebas con archivos reales que solo existen en el equipo del profesor).
- Los respaldos JSON que exporta la web contienen datos reales: no los subas al repositorio.

## Cómo se proyecta
1. Por curso, un componente está registrado si lo tiene al menos la mitad del grupo; lo demás está pendiente.
2. Acumulado = puntos de lo registrado (Aprovechamiento I /25, Interciclo /20, Aprovechamiento II /25, Final /30).
3. Cada pendiente se estima con regresión a la media del curso, por tipo (aprovechamiento o examen), con k = 0,6
   por defecto o calibrado con semestres cerrados.
4. La probabilidad de aprobar sale de una normal truncada al rango alcanzable; los aprobados por curso, de una
   distribución Poisson-binomial exacta (intervalo del 90 %).

Lógica: `logica/proyeccion.py` (Python) y `web/js/proyeccion.js` (port verificado: mismas cifras).

## Pruebas
```powershell
node --test web/tests/lectores.test.mjs   # lectores web con datos sintéticos
```
