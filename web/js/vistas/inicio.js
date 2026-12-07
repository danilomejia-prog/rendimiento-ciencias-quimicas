// Pantalla de inicio: elegir la carrera. Las notas de cada carrera se guardan y se ven por separado.
import { html, poner } from "../dom.js";
import { n } from "../formato.js";

export function montar(raiz, { carreras, todos, cargando, recordada }) {
  const cuenta = (slug) => todos.reduce((t, p) => t + p.registros.filter((r) => r.carrera === slug).length, 0);
  poner(raiz, html`
    <header class="inicio__cab">
      <img class="logo logo--grande" src="assets/logo-ciencias-quimicas.png" width="303" height="115" alt="Universidad de Cuenca, Facultad de Ciencias Químicas">
      <h1>Rendimiento académico</h1>
      <p class="lead">Elige la carrera para cargar sus notas, ver estadísticas y proyectar quién aprueba o pierde.</p>
    </header>
    <nav aria-label="Carreras">
      <ul class="carreras">
        ${carreras.map((c) => {
          const k = cuenta(c.slug);
          const nota = cargando ? "" : k ? `${n(k, 0)} registros guardados` : "Sin notas todavía";
          return html`<li><a class="carrera" href="#/${c.slug}" data-carrera="${c.slug}"${c.slug === recordada ? ' data-recordada="true"' : ""}>
            <span class="carrera__nombre">${c.nombre}</span>
            <span class="carrera__nota">${nota}${c.slug === recordada ? (nota ? ". " : "") + "La última que abriste" : ""}</span>
          </a></li>`;
        })}
      </ul>
    </nav>
  `);
}
