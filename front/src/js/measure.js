// ==========================================================
// OpenVigieFeu — outil « Calcul de distance/superfiicie »
// Mode Distance : ligne brisée, longueur totale.
// Mode Superfiicie : polygone, surface et périmètre.
// Points placés par clic, tracé terminé par un double-clic ; la mesure
// est mise à jour en direct pendant le déplacement de la souris.
// ==========================================================
import * as maplibregl from "https://unpkg.com/maplibre-gl@6.22.0/dist/maplibre-gl.mjs";
import map, { mapReady } from "./map.js";
import { distance, lineLength, perimeter, polygonArea, formatLength, formatArea } from "./geo.js";

const panel = document.getElementById("measure");
const modeButtons = panel.querySelectorAll("[data-measure-mode]");
const help = document.getElementById("measure-help");
const lengthRow = document.getElementById("measure-length-row");
const areaRow = document.getElementById("measure-area-row");
const perimeterRow = document.getElementById("measure-perimeter-row");
const lengthValue = document.getElementById("measure-length");
const areaValue = document.getElementById("measure-area");
const perimeterValue = document.getElementById("measure-perimeter");
const finishButton = document.getElementById("measure-finish");
const resetButton = document.getElementById("measure-reset");
const copyButtons = panel.querySelectorAll("[data-copy]");
const mapContainer = map.getContainer();

const COLOR = getComputedStyle(document.documentElement).getPropertyValue("--color-measure").trim();

let active = false;
let mode = "distance";   // "distance" | "area"
let drawing = false;
let points = [];          // sommets [lng, lat]
let label = null;         // étiquette de la mesure sur la carte

// ==========================================================
// Activation, mode et boutons
// ==========================================================
document.addEventListener("tool-toggle", (event) => {
  if (event.detail.tool !== "mesure") return;

  active = event.detail.active;
  panel.hidden = !active;
  clear();
  if (active) startDrawing();
  else stopDrawing();
});

modeButtons.forEach((button) => {
  button.addEventListener("click", () => {
    mode = button.dataset.measureMode;
    modeButtons.forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
    clear();
    startDrawing();
  });
});

finishButton.addEventListener("click", finish);
resetButton.addEventListener("click", () => {
  clear();
  startDrawing();
});

// Copie de la valeur affichée à côté du bouton
panel.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-copy]");
  if (!button) return;

  const text = document.getElementById(button.dataset.copy).textContent;
  await navigator.clipboard.writeText(text);

  button.textContent = "Copié";
  button.classList.add("is-done");
  setTimeout(() => {
    button.textContent = "Copier";
    button.classList.remove("is-done");
  }, 1500);
});

function minPoints() {
  return mode === "area" ? 3 : 2;
}

function startDrawing() {
  drawing = true;
  mapContainer.classList.add("is-picking");
  map.doubleClickZoom.disable(); // le double-clic sert à terminer le tracé
  help.hidden = false;
  update();
}

function stopDrawing() {
  drawing = false;
  mapContainer.classList.remove("is-picking");
  map.doubleClickZoom.enable();
  help.hidden = true;
  update();
}

function finish() {
  if (points.length < minPoints()) return;
  stopDrawing();
}

function clear() {
  points = [];
  label?.remove();
  label = null;
  update();
}

// ==========================================================
// Interaction avec la carte
// ==========================================================
map.on("click", (event) => {
  if (!active) return;
  if (event.originalEvent?.target?.closest?.(".maplibregl-marker")) return;

  if (!drawing) {
    // Une mesure est affichée : un nouveau clic en commence une nouvelle
    clear();
    startDrawing();
  }
  points.push([event.lngLat.lng, event.lngLat.lat]);
  update();
});

map.on("dblclick", (event) => {
  if (!active || !drawing) return;
  event.preventDefault();
  // Le double-clic a déjà ajouté deux fois le même point : on retire le doublon
  const [a, b] = points.slice(-2);
  if (a && b && distance(a, b) < 1) points.pop();
  finish();
});

map.on("mousemove", (event) => {
  if (active && drawing && points.length) update([event.lngLat.lng, event.lngLat.lat]);
});

// ==========================================================
// Mise à jour : chiffres, tracé et étiquette
// ==========================================================
function update(cursor) {
  // Pendant le tracé, la position de la souris compte comme un point provisoire
  const shape = cursor ? [...points, cursor] : points;

  lengthRow.hidden = mode !== "distance";
  areaRow.hidden = mode !== "area";
  perimeterRow.hidden = mode !== "area";

  let summary = "";
  if (mode === "distance") {
    const length = lineLength(shape);
    lengthValue.textContent = shape.length >= 2 ? formatLength(length) : "—";
    summary = shape.length >= 2 ? formatLength(length) : "";
  } else {
    const area = polygonArea(shape);
    areaValue.textContent = shape.length >= 3 ? formatArea(area) : "—";
    perimeterValue.textContent = shape.length >= 2 ? formatLength(perimeter(shape)) : "—";
    summary = shape.length >= 3 ? formatArea(area) : "";
  }

  // Boutons « Copier » : masqués tant qu'il n'y a pas de valeur
  for (const button of copyButtons) {
    button.hidden = document.getElementById(button.dataset.copy).textContent === "—";
  }

  finishButton.hidden = !(drawing && points.length >= minPoints());
  resetButton.hidden = points.length === 0;

  renderShape(shape, cursor);
  renderLabel(shape, summary);
}

// ---------- Couches du tracé ----------
const SOURCE_ID = "measure-shape";

async function renderShape(shape, cursor) {
  await mapReady;
  const features = [];

  if (mode === "area" && shape.length >= 3) {
    features.push(feature("Polygon", [[...shape, shape[0]]], "fill"));
  }
  // Partie validée en trait plein, segment(s) vers la souris en pointillés
  const closed = mode === "area" && !drawing && points.length >= 3;
  if (points.length >= 2) {
    features.push(feature("LineString", closed ? [...points, points[0]] : points, "line"));
  }
  if (cursor && points.length) {
    const preview = mode === "area" && points.length >= 2
      ? [points.at(-1), cursor, points[0]]
      : [points.at(-1), cursor];
    features.push(feature("LineString", preview, "preview"));
  }
  for (const p of points) features.push(feature("Point", p, "vertex"));

  const data = { type: "FeatureCollection", features };
  const source = map.getSource(SOURCE_ID);
  if (source) {
    source.setData(data);
    return;
  }

  map.addSource(SOURCE_ID, { type: "geojson", data });
  const beforeId = map.getStyle().layers.find((layer) => layer.type === "symbol")?.id;
  const kind = (k) => ["==", ["get", "kind"], k];
  map.addLayer({
    id: `${SOURCE_ID}-fill`, type: "fill", source: SOURCE_ID, filter: kind("fill"),
    paint: { "fill-color": COLOR, "fill-opacity": 0.15 },
  }, beforeId);
  map.addLayer({
    id: `${SOURCE_ID}-casing`, type: "line", source: SOURCE_ID, filter: kind("line"),
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": "#ffffff", "line-width": 6 },
  }, beforeId);
  map.addLayer({
    id: `${SOURCE_ID}-line`, type: "line", source: SOURCE_ID, filter: kind("line"),
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": COLOR, "line-width": 3 },
  }, beforeId);
  map.addLayer({
    id: `${SOURCE_ID}-preview`, type: "line", source: SOURCE_ID, filter: kind("preview"),
    paint: { "line-color": COLOR, "line-width": 2, "line-dasharray": [2, 2] },
  }, beforeId);
  map.addLayer({
    id: `${SOURCE_ID}-vertices`, type: "circle", source: SOURCE_ID, filter: kind("vertex"),
    paint: {
      "circle-radius": 4,
      "circle-color": "#ffffff",
      "circle-stroke-color": COLOR,
      "circle-stroke-width": 2,
    },
  });
}

function feature(type, coordinates, kind) {
  return { type: "Feature", properties: { kind }, geometry: { type, coordinates } };
}

// ---------- Étiquette de la mesure sur la carte ----------
// Distance : au dernier point ; superfiicie : au centre du polygone.
function renderLabel(shape, summary) {
  if (!summary) {
    label?.remove();
    label = null;
    return;
  }
  if (!label) {
    const element = document.createElement("div");
    element.className = "measure-label";
    label = new maplibregl.Marker({ element, anchor: mode === "area" ? "center" : "bottom-left", offset: mode === "area" ? [0, 0] : [8, -8] });
  }
  label.getElement().textContent = summary;

  const position = mode === "area"
    ? shape.reduce(([x, y], [lng, lat]) => [x + lng / shape.length, y + lat / shape.length], [0, 0])
    : shape.at(-1);
  label.setLngLat(position).addTo(map);
}
