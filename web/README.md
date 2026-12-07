# Rendimiento académico, Facultad de Ciencias Químicas (versión web)

Aplicación estática (HTML, CSS y módulos ES, sin build ni backend) para cargar notas exportadas de NOVA (PDF o CSV), ver estadísticas y proyectar quién aprueba o pierde.

Al abrir la aplicación se elige la carrera (Ingeniería Ambiental, Química, Industrial o Bioquímica y Farmacia). Las rutas son `#/inicio` y `#/<carrera>/<vista>`, con los slugs `ambiental`, `quimica`, `industrial` y `bioquimica`. Cada registro guarda su carrera, que se asigna desde el programa de NOVA (`js/carreras.js`); los datos antiguos sin carrera se derivan del programa. Incluye la regla del interciclo: con 27 puntos o menos de 45 (Aprovechamiento I más Examen Interciclo) la categoría sube como mínimo a Riesgo alto; se ajusta en Modelo.

## Privacidad

Los archivos se leen solo en el navegador y nunca se envían a ningún servidor. Los registros se guardan en IndexedDB y los parámetros en localStorage. Solo se descargan de internet pdf.js (cdnjs, versión fija 4.4.168) y las fuentes de Google Fonts. Este repositorio es público: no subas PDF, CSV ni respaldos con datos reales. Las pruebas de `tests/` usan datos inventados.

## Uso local

```
python -m http.server 8790 --directory web
```

Abre http://localhost:8790/. Pruebas: `node --test web/tests/lectores.test.mjs`.

## Publicar en GitHub Pages

Publica la carpeta `web/` como raíz (incluye `.nojekyll`).

## Estructura

- `index.html`, `app.css` (sobre `tokens.css` y `base.css`)
- `js/proyeccion.js`: modelo de proyección. `js/lectores/`: PDF, CSV y normalización.
- `js/almacen.js`: IndexedDB, respaldo JSON y preferencias. `js/graficos.js`: SVG a mano. `js/vistas/`: una por pestaña.
- `js/carreras.js`: lista de carreras y asignación desde el programa. `assets/`: logo de la facultad.
- `plantilla.csv`: plantilla simple vacía.
