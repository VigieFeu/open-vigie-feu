// ==========================================================
// OpenVigieFeu — outil « Profil altimétrique »
// L'utilisateur trace une ligne sur la carte (ou reprend l'itinéraire
// calculé) ; les altitudes sont lues dans les tuiles Mapterhorn et
// affichées sous forme de graphique, synchronisé avec la carte.
// ==========================================================
import * as maplibregl from "https://unpkg.com/maplibre-gl@6.22.0/dist/maplibre-gl.mjs";
import map, { mapReady } from "./map.js";
import { distance } from "./geo.js";
import { readElevations } from "./dem.js";

// ---------- Réglages ----------
const SAMPLES = 300;       // nombre de points d'altitude le long du tracé

const panel = document.getElementById("profile");
const help = document.getElementById("profile-help");
const finishButton = document.getElementById("profile-finish");
const routeButton = document.getElementById("profile-from-route");
const resetButton = document.getElementById("profile-reset");
const status = document.getElementById("profile-status");
const result = document.getElementById("profile-result");
const chartContainer = document.getElementById("profile-chart");
const mapContainer = map.getContainer();

const COLOR = getComputedStyle(document.documentElement).getPropertyValue("--color-profile").trim();

let active = false;
let drawing = false;     // tracé en cours
let points = [];         // sommets cliqués [lng, lat]
let routeGeometry = null; // dernier itinéraire calculé (outil Itinéraire)
let runId = 0;           // pour ignorer un calcul remplacé par un plus récent

// ==========================================================
// Activation et boutons
// ==========================================================
document.addEventListener("tool-toggle", (event) => {
  if (event.detail.tool !== "profil") return;

  active = event.detail.active;
  panel.hidden = !active;
  if (active) {
    clearProfile();
    startDrawing();
  } else {
    clearProfile();
    stopDrawing();
  }
});

document.addEventListener("route-change", (event) => {
  routeGeometry = event.detail.geometry;
  routeButton.hidden = !routeGeometry;
});

finishButton.addEventListener("click", finishDrawing);
resetButton.addEventListener("click", () => {
  clearProfile();
  startDrawing();
});
routeButton.addEventListener("click", () => {
  if (!routeGeometry) return;
  clearProfile();
  stopDrawing();
  computeProfile(routeGeometry.coordinates);
});

// ==========================================================
// Tracé de la ligne sur la carte
// ==========================================================
function startDrawing() {
  drawing = true;
  points = [];
  mapContainer.classList.add("is-picking");
  map.doubleClickZoom.disable(); // le double-clic sert à terminer le tracé
  help.hidden = false;
  updateButtons();
  renderLine();
}

function stopDrawing() {
  drawing = false;
  mapContainer.classList.remove("is-picking");
  map.doubleClickZoom.enable();
  help.hidden = true;
  updateButtons();
}

function finishDrawing() {
  if (points.length < 2) return;
  stopDrawing();
  renderLine();
  computeProfile(points);
}

map.on("click", (event) => {
  if (!active) return;
  if (event.originalEvent?.target?.closest?.(".maplibregl-marker")) return;

  if (!drawing) {
    // Un profil est affiché : un nouveau clic commence un nouveau tracé
    clearProfile();
    startDrawing();
  }
  points.push([event.lngLat.lng, event.lngLat.lat]);
  updateButtons();
  renderLine();
});

map.on("dblclick", (event) => {
  if (!active || !drawing) return;
  event.preventDefault();
  // Le double-clic a déjà ajouté deux fois le même point : on retire le doublon
  const [a, b] = points.slice(-2);
  if (a && b && distance(a, b) < 1) points.pop();
  finishDrawing();
});

map.on("mousemove", (event) => {
  if (active && drawing && points.length) renderLine([event.lngLat.lng, event.lngLat.lat]);
});

function updateButtons() {
  finishButton.hidden = !(drawing && points.length >= 2);
  resetButton.hidden = points.length === 0 && result.hidden;
}

// ---------- Couches de la ligne tracée ----------
const SOURCE_ID = "profile-line";

async function renderLine(cursor) {
  await mapReady;
  const features = [];
  if (points.length >= 2) {
    features.push(lineFeature(points, "line"));
  }
  if (cursor && points.length) {
    features.push(lineFeature([points.at(-1), cursor], "preview"));
  }
  for (const p of points) {
    features.push({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: p } });
  }
  const data = { type: "FeatureCollection", features };

  const source = map.getSource(SOURCE_ID);
  if (source) {
    source.setData(data);
    return;
  }

  map.addSource(SOURCE_ID, { type: "geojson", data });
  const beforeId = map.getStyle().layers.find((layer) => layer.type === "symbol")?.id;
  map.addLayer({
    id: `${SOURCE_ID}-casing`,
    type: "line",
    source: SOURCE_ID,
    filter: ["==", ["get", "kind"], "line"],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": "#ffffff", "line-width": 7 },
  }, beforeId);
  map.addLayer({
    id: `${SOURCE_ID}-line`,
    type: "line",
    source: SOURCE_ID,
    filter: ["==", ["get", "kind"], "line"],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": COLOR, "line-width": 4 },
  }, beforeId);
  map.addLayer({
    id: `${SOURCE_ID}-preview`,
    type: "line",
    source: SOURCE_ID,
    filter: ["==", ["get", "kind"], "preview"],
    paint: { "line-color": COLOR, "line-width": 2, "line-dasharray": [2, 2] },
  }, beforeId);
  map.addLayer({
    id: `${SOURCE_ID}-vertices`,
    type: "circle",
    source: SOURCE_ID,
    filter: ["==", ["geometry-type"], "Point"],
    paint: {
      "circle-radius": 4,
      "circle-color": "#ffffff",
      "circle-stroke-color": COLOR,
      "circle-stroke-width": 2,
    },
  });
}

function lineFeature(coordinates, kind) {
  return { type: "Feature", properties: { kind }, geometry: { type: "LineString", coordinates } };
}

// ==========================================================
// Calcul du profil
// ==========================================================
async function computeProfile(line) {
  const id = ++runId;
  result.hidden = true;
  setStatus("Calcul du profil…");

  try {
    const samples = sampleLine(line, SAMPLES);
    await readElevations(samples);
    if (id !== runId) return; // un autre calcul a été lancé entre-temps

    const valid = samples.filter((s) => s.elevation !== null);
    if (valid.length < 2) {
      setStatus("Pas de données d'altitude sur ce tracé");
      return;
    }
    setStatus("");
    showStats(samples, valid);
    renderChart(samples);
    result.hidden = false;
    updateButtons();
  } catch (error) {
    if (id !== runId) return;
    console.error("Profil :", error);
    setStatus("Impossible de lire les altitudes");
  }
}

// Points régulièrement espacés le long de la ligne : { lngLat, distance (m) }
function sampleLine(line, count) {
  const cumulative = [0];
  for (let i = 1; i < line.length; i++) {
    cumulative.push(cumulative[i - 1] + distance(line[i - 1], line[i]));
  }
  const total = cumulative.at(-1);
  const samples = [];
  let segment = 1;
  for (let i = 0; i < count; i++) {
    const d = (total * i) / (count - 1);
    while (segment < line.length - 1 && cumulative[segment] < d) segment++;
    const d0 = cumulative[segment - 1];
    const d1 = cumulative[segment];
    const t = d1 > d0 ? (d - d0) / (d1 - d0) : 0;
    const [x0, y0] = line[segment - 1];
    const [x1, y1] = line[segment];
    samples.push({ lngLat: [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t], distance: d, elevation: null });
  }
  return samples;
}

// ==========================================================
// Affichage : chiffres clés
// ==========================================================
function showStats(samples, valid) {
  const elevations = valid.map((s) => s.elevation);
  let gain = 0;
  let loss = 0;
  for (let i = 1; i < valid.length; i++) {
    const delta = valid[i].elevation - valid[i - 1].elevation;
    if (delta > 0) gain += delta;
    else loss -= delta;
  }
  document.getElementById("profile-length").textContent = formatDistance(samples.at(-1).distance);
  document.getElementById("profile-min").textContent = formatElevation(Math.min(...elevations));
  document.getElementById("profile-max").textContent = formatElevation(Math.max(...elevations));
  document.getElementById("profile-gain").textContent = formatElevation(gain);
  document.getElementById("profile-loss").textContent = formatElevation(loss);
}

// ==========================================================
// Affichage : graphique SVG (aire + courbe, réticule au survol)
// ==========================================================
const SVG_NS = "http://www.w3.org/2000/svg";
const WIDTH = 356;
const HEIGHT = 160;
const MARGIN = { top: 8, right: 8, bottom: 22, left: 44 };

let hoverMarker = null;

function renderChart(samples) {
  const valid = samples.filter((s) => s.elevation !== null);
  const total = samples.at(-1).distance;
  const yTicks = niceTicks(
    Math.min(...valid.map((s) => s.elevation)),
    Math.max(...valid.map((s) => s.elevation)),
    4
  );
  const xTicks = niceTicks(0, total / 1000, 4).filter((t) => t * 1000 <= total * 1.001);
  const yMin = yTicks[0];
  const yMax = yTicks.at(-1);

  const plotW = WIDTH - MARGIN.left - MARGIN.right;
  const plotH = HEIGHT - MARGIN.top - MARGIN.bottom;
  const x = (d) => MARGIN.left + (d / total) * plotW;
  const y = (e) => MARGIN.top + (1 - (e - yMin) / (yMax - yMin)) * plotH;
  const baseline = MARGIN.top + plotH;

  const svg = el("svg", {
    viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
    width: WIDTH,
    height: HEIGHT,
    class: "profile-svg",
    tabindex: 0,
    role: "img",
    "aria-label": "Profil altimétrique. Flèches gauche et droite pour parcourir les valeurs.",
  });

  // Grille horizontale et graduations
  for (const t of yTicks) {
    svg.append(el("line", { x1: MARGIN.left, x2: WIDTH - MARGIN.right, y1: y(t), y2: y(t), class: "profile-grid" }));
    svg.append(text(formatNumber(t), MARGIN.left - 6, y(t), { "text-anchor": "end", "dominant-baseline": "middle" }));
  }
  for (const t of xTicks) {
    svg.append(text(`${formatNumber(t)} km`, x(t * 1000), HEIGHT - 6, {
      "text-anchor": t === 0 ? "start" : "middle",
    }));
  }

  // Aire et courbe ; une absence de données coupe le tracé
  let line = "";
  let area = "";
  let runStart = null;
  let previous = null;
  for (const s of samples) {
    if (s.elevation === null) {
      if (previous) area += `L${x(previous.distance)},${baseline}Z`;
      runStart = previous = null;
      continue;
    }
    const cmd = previous ? "L" : "M";
    line += `${cmd}${x(s.distance)},${y(s.elevation)}`;
    if (!previous) {
      runStart = s;
      area += `M${x(s.distance)},${baseline}L${x(s.distance)},${y(s.elevation)}`;
    } else {
      area += `L${x(s.distance)},${y(s.elevation)}`;
    }
    previous = s;
  }
  if (previous && runStart) area += `L${x(previous.distance)},${baseline}Z`;

  svg.append(el("path", { d: area, class: "profile-area", fill: COLOR }));
  svg.append(el("path", { d: line, class: "profile-curve", stroke: COLOR }));

  // Réticule (masqué tant qu'on ne survole pas)
  const crosshair = el("line", { y1: MARGIN.top, y2: baseline, class: "profile-crosshair" });
  const dot = el("circle", { r: 4, class: "profile-dot", fill: COLOR });
  const hoverLayer = el("g", { class: "profile-hover", visibility: "hidden" });
  hoverLayer.append(crosshair, dot);
  svg.append(hoverLayer);

  // Zone de survol : tout le graphique, pas seulement la courbe
  const hit = el("rect", {
    x: MARGIN.left, y: MARGIN.top, width: plotW, height: plotH, fill: "transparent",
  });
  svg.append(hit);

  const tooltip = document.createElement("div");
  tooltip.className = "profile-tooltip";
  tooltip.hidden = true;
  const tooltipValue = document.createElement("strong");
  const tooltipLabel = document.createElement("span");
  tooltip.append(tooltipValue, tooltipLabel);

  chartContainer.replaceChildren(svg, tooltip);

  // ---------- Survol et clavier ----------
  let current = -1;

  function show(index) {
    current = Math.max(0, Math.min(samples.length - 1, index));
    const s = samples[current];
    hoverLayer.setAttribute("visibility", "visible");
    crosshair.setAttribute("x1", x(s.distance));
    crosshair.setAttribute("x2", x(s.distance));

    if (s.elevation === null) {
      dot.setAttribute("visibility", "hidden");
      tooltipValue.textContent = "Pas de donnée";
    } else {
      dot.setAttribute("visibility", "visible");
      dot.setAttribute("cx", x(s.distance));
      dot.setAttribute("cy", y(s.elevation));
      tooltipValue.textContent = formatElevation(s.elevation);
    }
    tooltipLabel.textContent = `à ${formatDistance(s.distance)}`;
    tooltip.hidden = false;
    // Infobulle à droite du réticule, ou à gauche près du bord droit
    const left = x(s.distance);
    tooltip.style.left = `${left}px`;
    tooltip.classList.toggle("is-left", left > WIDTH * 0.65);

    // Repère synchronisé sur la carte
    if (!hoverMarker) {
      const element = document.createElement("div");
      element.className = "profile-map-marker";
      hoverMarker = new maplibregl.Marker({ element });
    }
    hoverMarker.setLngLat(s.lngLat).addTo(map);
  }

  function hide() {
    current = -1;
    hoverLayer.setAttribute("visibility", "hidden");
    tooltip.hidden = true;
    hoverMarker?.remove();
  }

  svg.addEventListener("pointermove", (event) => {
    const rect = svg.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * WIDTH;
    const d = ((px - MARGIN.left) / plotW) * total;
    if (d < 0 || d > total) return hide();
    show(Math.round((d / total) * (samples.length - 1)));
  });
  svg.addEventListener("pointerleave", hide);
  svg.addEventListener("focus", () => show(current >= 0 ? current : 0));
  svg.addEventListener("blur", hide);
  svg.addEventListener("keydown", (event) => {
    const step = event.shiftKey ? 30 : 3;
    if (event.key === "ArrowRight") show(current + step);
    else if (event.key === "ArrowLeft") show(current - step);
    else if (event.key === "Home") show(0);
    else if (event.key === "End") show(samples.length - 1);
    else return;
    event.preventDefault();
  });
}

function el(name, attributes = {}) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

function text(content, x, y, attributes) {
  const node = el("text", { x, y, class: "profile-axis-label", ...attributes });
  node.textContent = content;
  return node;
}

// Graduations « rondes » (1, 2, 5 × 10^n) couvrant [min, max]
function niceTicks(min, max, count) {
  if (max - min < 1e-9) {
    min -= 10;
    max += 10;
  }
  const raw = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw);
  const ticks = [];
  for (let t = Math.floor(min / step) * step; t <= max + step * 0.999; t += step) {
    ticks.push(Number(t.toFixed(6)));
  }
  return ticks;
}

// ==========================================================
// Réinitialisation et utilitaires
// ==========================================================
function clearProfile() {
  runId++;
  points = [];
  result.hidden = true;
  chartContainer.replaceChildren();
  hoverMarker?.remove();
  setStatus("");
  renderLine();
  updateButtons();
}

function setStatus(message) {
  status.textContent = message;
}

function formatNumber(value) {
  return value.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
}

function formatElevation(meters) {
  return `${Math.round(meters).toLocaleString("fr-FR")} m`;
}

function formatDistance(meters) {
  return meters < 1000
    ? `${Math.round(meters)} m`
    : `${(meters / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} km`;
}
