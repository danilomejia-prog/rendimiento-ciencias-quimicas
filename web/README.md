# Rendimiento Ingeniería Ambiental (versión web)

Aplicación estática (HTML, CSS y módulos ES, sin build ni backend) para cargar notas exportadas de NOVA (PDF o CSV), ver estadísticas y proyectar quién aprueba o pierde.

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
- `plantilla.csv`: plantilla simple vacía.
