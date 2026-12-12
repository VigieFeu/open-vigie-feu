// ==========================================================
// OpenVigieFeu — outil « Calcul d'itinéraire »
// L'utilisateur clique un point de départ puis un point d'arrivée
// sur la carte ; l'itinéraire est calculé par OSRM et tracé.
// Doc API : https://project-osrm.org/docs/v5.24.0/api/#route-service
//
// Attention : router.project-osrm.org est le serveur de démonstration
// d'OSRM (voiture uniquement, usage limité, sans garantie). Pour la
// production, il faudra héberger sa propre instance d'OSRM.
// ==========================================================
import * as maplibregl from "https://unpkg.com/maplibre-gl@6.22.0/dist/maplibre-gl.mjs";
import map, { mapReady } from "./map.js";

const OSRM_URL = "https://router.project-osrm.org/route/v1/driving";

const panel = document.getElementById("routing");
const startLabel = document.getElementById("routing-start");
const endLabel = document.getElementById("routing-end");
const status = document.getElementById("routing-status");
const resetButton = document.getElementById("routing-reset");
const swapButton = document.getElementById("routing-swap");
const mapContainer = map.getContainer();

// Couleurs reprises des variables CSS, pour rester cohérent avec la légende du panneau
const css = getComputedStyle(document.documentElement);
const COLORS = {
  route: css.getPropertyValue("--color-route").trim(),
  start: css.getPropertyValue("--color-route-start").trim(),
  end: css.getPropertyValue("--color-route-end").trim(),
};

let active = false;
let start = null;      // { marker, lngLat }
let end = null;
let controller = null;

// ---------- Activation via le menu d'outils ----------
document.addEventListener("tool-toggle", (event) => {
  if (event.detail.tool !== "itineraire") return;

  active = event.detail.active;
  panel.hidden = !active;
  if (active) {
    // On retrouve l'itinéraire précédent s'il y en a un ; sinon on attend un départ
    if (!start) reset();
    else if (!end) mapContainer.classList.add("is-picking");
  } else {
    // L'itinéraire reste affiché (il peut servir au profil altimétrique) ;
    // seuls les clics sur la carte sont désactivés.
    if (start && !end) reset(); // tracé inachevé : on l'abandonne
    mapContainer.classList.remove("is-picking");
  }
});

resetButton.addEventListener("click", reset);
swapButton.addEventListener("click", swap);

// ---------- Clics sur la carte ----------
map.on("click", (event) => {
  if (!active) return;
  // Un clic (ou la fin d'un glisser) sur un marqueur ne doit pas poser de nouveau point
  if (event.originalEvent?.target?.closest?.(".maplibregl-marker")) return;

  if (!start) {
    start = createPoint(event.lngLat, COLORS.start);
    startLabel.textContent = formatLngLat(event.lngLat);
    endLabel.textContent = "cliquez sur la carte";
  } else if (!end) {
    end = createPoint(event.lngLat, COLORS.end);
    endLabel.textContent = formatLngLat(event.lngLat);
    mapContainer.classList.remove("is-picking");
    swapButton.hidden = false;
    computeRoute();
  } else {
    // Un itinéraire est déjà affiché : un nouveau clic recommence avec un nouveau départ
    reset();
    start = createPoint(event.lngLat, COLORS.start);
    startLabel.textContent = formatLngLat(event.lngLat);
    endLabel.textContent = "cliquez sur la carte";
  }
});

// Marqueur déplaçable : l'itinéraire est recalculé après le déplacement
function createPoint(lngLat, color) {
  const point = { lngLat, marker: null };
  point.marker = new maplibregl.Marker({ color, draggable: true })
    .setLngLat(lngLat)
    .addTo(map);
  point.marker.on("dragend", () => {
    point.lngLat = point.marker.getLngLat();
    const label = point === start ? startLabel : endLabel;
    label.textContent = formatLngLat(point.lngLat);
    if (start && end) computeRoute();
  });
  return point;
}

// ---------- Appel à OSRM ----------
async function computeRoute() {
  if (controller) controller.abort();
  controller = new AbortController();

  const coords = [start.lngLat, end.lngLat]
    .map(({ lng, lat }) => `${lng.toFixed(6)},${lat.toFixed(6)}`)
    .join(";");
  const url = `${OSRM_URL}/${coords}?overview=full&geometries=geojson`;

  setStatus("Calcul en cours…");
  try {
    const response = await fetch(url, { signal: controller.signal });
    const data = await response.json();

    if (data.code !== "Ok" || !data.routes?.length) {
      drawRoute(null);
      setStatus(
        data.code === "NoRoute"
          ? "Aucun itinéraire trouvé entre ces deux points"
          : "Impossible de calculer l'itinéraire"
      );
      return;
    }

    const route = data.routes[0];
    drawRoute(route.geometry);
    fitToRoute(route.geometry.coordinates);

    // OSRM renvoie la voie la plus proche de chaque point cliqué
    const [from, to] = data.waypoints;
    if (from.name) startLabel.textContent = from.name;
    if (to.name) endLabel.textContent = to.name;

    status.innerHTML = "";
    const summary = document.createElement("strong");
    summary.textContent = `${formatDistance(route.distance)} · ${formatDuration(route.duration)}`;
    status.append(summary, document.createTextNode(" en voiture"));
    resetButton.hidden = false;
  } catch (error) {
    if (error.name === "AbortError") return; // calcul remplacé par un plus récent
    console.error("Itinéraire :", error);
    setStatus("Le service de calcul d'itinéraire ne répond pas");
    resetButton.hidden = false;
  }
}

// ---------- Tracé sur la carte ----------
const SOURCE_ID = "routing-route";

async function drawRoute(geometry) {
  // Prévient les autres outils (profil altimétrique) du nouvel itinéraire
  document.dispatchEvent(new CustomEvent("route-change", { detail: { geometry } }));

  await mapReady;
  const data = geometry
    ? { type: "Feature", properties: {}, geometry }
    : { type: "FeatureCollection", features: [] };

  const source = map.getSource(SOURCE_ID);
  if (source) {
    source.setData(data);
    return;
  }

  map.addSource(SOURCE_ID, { type: "geojson", data });

  // Le tracé est inséré sous les libellés du fond (noms de villes, de routes…)
  // pour qu'ils restent lisibles par-dessus l'itinéraire.
  const firstLabelLayer = map.getStyle().layers.find((layer) => layer.type === "symbol");
  const beforeId = firstLabelLayer?.id;

  // Liseré blanc sous le trait pour qu'il ressorte sur le fond OSM
  map.addLayer({
    id: `${SOURCE_ID}-casing`,
    type: "line",
    source: SOURCE_ID,
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": "#ffffff", "line-width": 8 },
  }, beforeId);
  map.addLayer({
    id: `${SOURCE_ID}-line`,
    type: "line",
    source: SOURCE_ID,
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": COLORS.route, "line-width": 5 },
  }, beforeId);
}

function fitToRoute(coordinates) {
  const bounds = coordinates.reduce(
    (b, coord) => b.extend(coord),
    new maplibregl.LngLatBounds(coordinates[0], coordinates[0])
  );
  // Marge plus large à gauche pour ne pas passer sous les panneaux d'outils
  map.fitBounds(bounds, {
    padding: { top: 60, bottom: 60, right: 60, left: 420 },
    maxZoom: 16,
  });
}

// ---------- Inversion du départ et de l'arrivée ----------
// Les marqueurs gardent leur couleur : seules leurs positions sont échangées.
function swap() {
  const startLngLat = start.lngLat;
  start.lngLat = end.lngLat;
  end.lngLat = startLngLat;
  start.marker.setLngLat(start.lngLat);
  end.marker.setLngLat(end.lngLat);

  const startText = startLabel.textContent;
  startLabel.textContent = endLabel.textContent;
  endLabel.textContent = startText;

  computeRoute();
}

// ---------- Réinitialisation ----------
function clear() {
  if (controller) controller.abort();
  start?.marker.remove();
  end?.marker.remove();
  start = end = null;
  drawRoute(null);
}

function reset() {
  clear();
  startLabel.textContent = "cliquez sur la carte";
  endLabel.textContent = "—";
  setStatus("");
  resetButton.hidden = true;
  swapButton.hidden = true;
  mapContainer.classList.add("is-picking");
}

// ---------- Utilitaires ----------
function setStatus(text) {
  status.textContent = text;
}

function formatLngLat({ lng, lat }) {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

function formatDistance(meters) {
  return meters < 1000
    ? `${Math.round(meters)} m`
    : `${(meters / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} km`;
}

// Durée en minutes, sans arrondi : String() donne tous les chiffres que le
// nombre JavaScript (double précision, ~17 chiffres significatifs) contient.
// OSRM fournit la durée au dixième de seconde près : seules les 3 premières
// décimales environ sont donc significatives.
function formatDuration(seconds) {
  const minutes = seconds / 60;
  return `${String(minutes).replace(".", ",")} min`;
}
