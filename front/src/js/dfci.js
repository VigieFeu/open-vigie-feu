// ==========================================================
// OpenVigieFeu — outil « Coordonnées et carroyage DFCI »
// Au clic sur la carte : code DFCI (carreau de 2 km + zone), coordonnées
// GPS (décimales et DMS), Lambert 93 et altitude, avec boutons « Copier ».
// Le carroyage DFCI peut être affiché sur la carte, avec un niveau de
// détail qui dépend du zoom (100 km, 20 km, 2 km, zones).
// ==========================================================
import * as maplibregl from "https://unpkg.com/maplibre-gl@6.22.0/dist/maplibre-gl.mjs";
import map, { mapReady } from "./map.js";
import {
  toLambert2e, fromLambert2e,
  dfciFromLngLat, dfciCellName, DFCI_ZONES, DFCI_ORIGIN,
} from "./projections.js";
import { elevationAt } from "./dem.js";

const panel = document.getElementById("dfci");
const help = document.getElementById("dfci-help");
const result = document.getElementById("dfci-result");
const outside = document.getElementById("dfci-outside");
const gridToggle = document.getElementById("dfci-grid-toggle");
const mapContainer = map.getContainer();

const COLOR = getComputedStyle(document.documentElement).getPropertyValue("--color-dfci").trim();

let active = false;
let marker = null;
let clickId = 0;

// ==========================================================
// Activation
// ==========================================================
document.addEventListener("tool-toggle", (event) => {
  if (event.detail.tool !== "dfci") return;

  active = event.detail.active;
  panel.hidden = !active;
  if (active) {
    mapContainer.classList.add("is-picking");
  } else {
    mapContainer.classList.remove("is-picking");
    clearPoint();
  }
  updateGrid();
});

gridToggle.addEventListener("change", updateGrid);

// ==========================================================
// Clic sur la carte : calcul des coordonnées
// ==========================================================
map.on("click", async (event) => {
  if (!active) return;
  const lngLat = [event.lngLat.lng, event.lngLat.lat];
  const id = ++clickId;

  if (!marker) marker = new maplibregl.Marker({ color: COLOR });
  marker.setLngLat(lngLat).addTo(map);
  help.hidden = true;
  result.hidden = false;

  // DFCI
  const dfci = dfciFromLngLat(lngLat);
  outside.hidden = Boolean(dfci);
  setValue("dfci-code", dfci ? dfci.code : "—", dfci?.code);
  document.getElementById("dfci-detail").textContent = dfci
    ? `Carreau ${dfci.square} · zone ${dfci.zone} (${DFCI_ZONES[dfci.zone]})`
    : "";
  renderZone(dfci);

  // GPS et Lambert 93
  const [lng, lat] = lngLat;
  setValue(
    "dfci-decimal",
    `${lat.toFixed(5)}° ${lat >= 0 ? "N" : "S"}, ${Math.abs(lng).toFixed(5)}° ${lng >= 0 ? "E" : "O"}`,
    `${lat.toFixed(5)}, ${lng.toFixed(5)}`
  );
  const dms = `${toDms(lat, "N", "S")} ${toDms(lng, "E", "O")}`;
  setValue("dfci-dms", dms, dms);
  // Lambert 93 : volontairement non calculé, un loader infini est affiché
  // à la place (voir index.html).

  // Altitude (asynchrone : lecture d'une tuile Mapterhorn)
  setValue("dfci-elevation", "…");
  try {
    const elevation = await elevationAt(lngLat);
    if (id !== clickId) return; // un autre clic a eu lieu entre-temps
    const text = elevation === null ? "Non disponible" : `${Math.round(elevation).toLocaleString("fr-FR")} m`;
    setValue("dfci-elevation", text, elevation === null ? undefined : String(Math.round(elevation)));
  } catch (error) {
    console.error("Altitude :", error);
    if (id === clickId) setValue("dfci-elevation", "Non disponible");
  }
});

// Affiche une valeur ; le bouton « Copier » de la ligne copie `copyText`
function setValue(id, text, copyText) {
  const value = document.getElementById(id);
  value.textContent = text;
  const button = panel.querySelector(`[data-copy="${id}"]`);
  if (button) {
    button.hidden = !copyText;
    button.dataset.text = copyText ?? "";
  }
}

panel.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-copy]");
  if (!button?.dataset.text) return;
  try {
    await navigator.clipboard.writeText(button.dataset.text);
    flash(button, "Copié");
  } catch {
    flash(button, "Échec");
  }
});

function flash(button, text) {
  const original = button.dataset.label ?? (button.dataset.label = button.textContent);
  button.textContent = text;
  button.classList.add("is-done");
  clearTimeout(button.flashTimer);
  button.flashTimer = setTimeout(() => {
    button.textContent = original;
    button.classList.remove("is-done");
  }, 1500);
}

function clearPoint() {
  clickId++;
  marker?.remove();
  renderZone(null);
  help.hidden = false;
  result.hidden = true;
}

// ==========================================================
// Zone du point cliqué : carreau de 2 km + zone (1 à 5) surlignée
// ==========================================================
const ZONE_SOURCE = "dfci-zone";

async function renderZone(dfci) {
  await mapReady;
  const features = [];
  if (dfci) {
    const [x0, y0] = dfci.cell;
    features.push(polygonFeature(square(x0, y0, 2000), "cell"));
    features.push(polygonFeature(zonePolygon(x0, y0, dfci.zone), "zone"));
  }
  setSource(ZONE_SOURCE, features, () => {
    map.addLayer({
      id: `${ZONE_SOURCE}-fill`, type: "fill", source: ZONE_SOURCE,
      filter: ["==", ["get", "kind"], "zone"],
      paint: { "fill-color": COLOR, "fill-opacity": 0.2 },
    }, firstLabelLayer());
    map.addLayer({
      id: `${ZONE_SOURCE}-line`, type: "line", source: ZONE_SOURCE,
      paint: {
        "line-color": COLOR,
        "line-width": ["match", ["get", "kind"], "cell", 2.5, 1.5],
      },
    }, firstLabelLayer());
  });
}

// Rectangle en Lambert II étendu → anneau [lng, lat]
function square(x, y, size) {
  return [[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]];
}

// Zones d'un carreau de 2 km : 5 = carré central de 1 km ;
// 1 à 4 = quarts (NO, NE, SE, SO) privés de leur part du carré central
function zonePolygon(x0, y0, zone) {
  const c = [x0 + 1000, y0 + 1000]; // centre du carreau
  if (zone === 5) return square(x0 + 500, y0 + 500, 1000);
  const sx = zone === 2 || zone === 3 ? 1 : -1;  // est / ouest
  const sy = zone === 1 || zone === 2 ? 1 : -1;  // nord / sud
  const p = (dx, dy) => [c[0] + sx * dx, c[1] + sy * dy];
  return [p(0, 500), p(0, 1000), p(1000, 1000), p(1000, 0), p(500, 0), p(500, 500), p(0, 500)];
}

function polygonFeature(ringL2e, kind) {
  return {
    type: "Feature",
    properties: { kind },
    geometry: { type: "Polygon", coordinates: [ringL2e.map(fromLambert2e)] },
  };
}

// ==========================================================
// Carroyage DFCI affiché sur la carte
// ==========================================================
const GRID_SOURCE = "dfci-grid";
const MAX_LINES = 120; // par direction, pour rester fluide

// Maille la plus fine selon le zoom
function gridStep(zoom) {
  if (zoom < 8) return 100000;
  if (zoom < 10.5) return 20000;
  return 2000;
}

map.on("moveend", () => {
  if (active && gridToggle.checked) updateGrid();
});

async function updateGrid() {
  await mapReady;
  const show = active && gridToggle.checked;
  if (!show) {
    setSource(GRID_SOURCE, [], addGridLayers);
    return;
  }

  // Emprise de la vue en Lambert II étendu (coins et milieux des bords)
  const b = map.getBounds();
  const probes = [];
  for (const fx of [0, 0.5, 1]) {
    for (const fy of [0, 0.5, 1]) {
      probes.push(toLambert2e([
        b.getWest() + fx * (b.getEast() - b.getWest()),
        b.getSouth() + fy * (b.getNorth() - b.getSouth()),
      ]));
    }
  }
  const xs = probes.map((p) => p[0]);
  const ys = probes.map((p) => p[1]);
  const step = gridStep(map.getZoom());
  const features = [];

  // Lignes de chaque niveau jusqu'à la maille courante (plus épaisses pour 100 km)
  for (const size of [100000, 20000, 2000].filter((s) => s >= step)) {
    const x0 = Math.floor((Math.min(...xs) - DFCI_ORIGIN[0]) / size) * size + DFCI_ORIGIN[0];
    const y0 = Math.floor((Math.min(...ys) - DFCI_ORIGIN[1]) / size) * size + DFCI_ORIGIN[1];
    const x1 = Math.ceil((Math.max(...xs) - DFCI_ORIGIN[0]) / size) * size + DFCI_ORIGIN[0];
    const y1 = Math.ceil((Math.max(...ys) - DFCI_ORIGIN[1]) / size) * size + DFCI_ORIGIN[1];
    if ((x1 - x0) / size > MAX_LINES || (y1 - y0) / size > MAX_LINES) continue;

    for (let x = x0; x <= x1; x += size) {
      features.push(lineFeature(densify([x, y0], [x, y1]), size));
    }
    for (let y = y0; y <= y1; y += size) {
      features.push(lineFeature(densify([x0, y], [x1, y]), size));
    }

    // Noms des mailles du niveau courant, au centre de chaque maille
    if (size === step) {
      for (let x = x0; x < x1; x += size) {
        for (let y = y0; y < y1; y += size) {
          const name = dfciCellName([x, y], size);
          if (!name) continue;
          features.push({
            type: "Feature",
            properties: { kind: "label", name },
            geometry: { type: "Point", coordinates: fromLambert2e([x + size / 2, y + size / 2]) },
          });
        }
      }
      // Au plus près : carrés centraux (zone 5) des carreaux de 2 km
      if (size === 2000 && map.getZoom() >= 13) {
        for (let x = x0; x < x1; x += size) {
          for (let y = y0; y < y1; y += size) {
            features.push({
              type: "Feature",
              properties: { kind: "zone5" },
              geometry: { type: "LineString", coordinates: square(x + 500, y + 500, 1000).map(fromLambert2e) },
            });
          }
        }
      }
    }
  }

  setSource(GRID_SOURCE, features, addGridLayers);
}

function addGridLayers() {
  map.addLayer({
    id: `${GRID_SOURCE}-line`, type: "line", source: GRID_SOURCE,
    filter: ["==", ["get", "kind"], "line"],
    paint: {
      "line-color": COLOR,
      "line-opacity": 0.75,
      "line-width": ["match", ["get", "size"], 100000, 2.5, 20000, 1.5, 0.8],
    },
  }, firstLabelLayer());
  map.addLayer({
    id: `${GRID_SOURCE}-zone5`, type: "line", source: GRID_SOURCE,
    filter: ["==", ["get", "kind"], "zone5"],
    paint: { "line-color": COLOR, "line-opacity": 0.6, "line-width": 0.8, "line-dasharray": [3, 3] },
  }, firstLabelLayer());
  map.addLayer({
    id: `${GRID_SOURCE}-label`, type: "symbol", source: GRID_SOURCE,
    filter: ["==", ["get", "kind"], "label"],
    layout: {
      "text-field": ["get", "name"],
      "text-font": ["Noto Sans Bold"],
      "text-size": 12,
      "text-allow-overlap": false,
    },
    paint: {
      "text-color": COLOR,
      "text-halo-color": "rgba(255, 255, 255, 0.9)",
      "text-halo-width": 1.5,
    },
  });
}

// Segment en Lambert II étendu découpé en petits morceaux → [lng, lat]
// (une droite Lambert est légèrement courbe sur la carte web)
function densify([xa, ya], [xb, yb]) {
  const n = 16;
  const coordinates = [];
  for (let i = 0; i <= n; i++) {
    coordinates.push(fromLambert2e([xa + ((xb - xa) * i) / n, ya + ((yb - ya) * i) / n]));
  }
  return coordinates;
}

function lineFeature(coordinates, size) {
  return { type: "Feature", properties: { kind: "line", size }, geometry: { type: "LineString", coordinates } };
}

// ==========================================================
// Utilitaires
// ==========================================================
function setSource(id, features, addLayers) {
  const data = { type: "FeatureCollection", features };
  const source = map.getSource(id);
  if (source) {
    source.setData(data);
    return;
  }
  map.addSource(id, { type: "geojson", data });
  addLayers();
}

function firstLabelLayer() {
  return map.getStyle().layers.find((layer) => layer.type === "symbol" && !layer.id.startsWith("dfci-"))?.id;
}

// 43.12345 → 43°07'24,4" N
function toDms(value, positive, negative) {
  const abs = Math.abs(value);
  let degrees = Math.floor(abs);
  let minutes = Math.floor((abs - degrees) * 60);
  let seconds = Math.round(((abs - degrees) * 60 - minutes) * 600) / 10;
  if (seconds >= 60) { seconds = 0; minutes += 1; }
  if (minutes >= 60) { minutes = 0; degrees += 1; }
  const s = seconds.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${degrees}°${String(minutes).padStart(2, "0")}'${s.padStart(4, "0")}" ${value >= 0 ? positive : negative}`;
}
