// ==========================================================
// OpenVigieFeu — outil « Géocodeur »
// Recherche d'adresses et de lieux (POI) via le service de
// géocodage de la Géoplateforme IGN, puis centrage de la carte.
// Doc : https://geoservices.ign.fr/documentation/services/services-geoplateforme/geocodage
// ==========================================================
import * as maplibregl from "https://unpkg.com/maplibre-gl@6.22.0/dist/maplibre-gl.mjs";
import map from "./map.js";

const API_URL = "https://data.geopf.fr/geocodage/search";
const MIN_CHARS = 3;      // nombre de caractères avant de lancer la recherche
const DEBOUNCE_MS = 250;  // délai après la dernière frappe
const LIMIT = 8;          // nombre maximum de résultats

// Fausse erreur technique : un géocodage validé sur FAKE_ERROR_EVERY affiche
// une modale d'erreur au lieu de centrer la carte. Mettre 0 pour désactiver.
const FAKE_ERROR_EVERY = 3;

const panel = document.getElementById("geocoder");
const input = document.getElementById("geocoder-input");
const list = document.getElementById("geocoder-results");
const status = document.getElementById("geocoder-status");

let results = [];
let activeIndex = -1;
let debounceTimer = null;
let controller = null;
let marker = null;
let geocodingCount = 0;

// ---------- Ouverture / fermeture via le menu d'outils ----------
document.addEventListener("tool-toggle", (event) => {
  if (event.detail.tool !== "geocodeur") return;

  panel.hidden = !event.detail.active;
  if (event.detail.active) {
    input.focus();
    input.select();
  } else {
    closeList();
  }
});

// ---------- Saisie ----------
input.addEventListener("input", () => {
  clearTimeout(debounceTimer);
  const query = input.value.trim();

  if (query.length < MIN_CHARS) {
    if (controller) controller.abort();
    closeList();

    // Champ vide : aucun message. Sinon, on indique combien de caractères saisir.
    if (query.length === 0) {
      setStatus("");
    } else {
      setStatus(`Saisissez au moins ${MIN_CHARS} caractères`);
    }
    return;
  }
  debounceTimer = setTimeout(() => search(query), DEBOUNCE_MS);
});

input.addEventListener("keydown", (event) => {
  switch (event.key) {
    case "ArrowDown":
      event.preventDefault();
      highlight(Math.min(activeIndex + 1, results.length - 1));
      break;
    case "ArrowUp":
      event.preventDefault();
      highlight(Math.max(activeIndex - 1, 0));
      break;
    case "Enter":
      event.preventDefault();
      if (results.length) select(activeIndex >= 0 ? activeIndex : 0);
      break;
    case "Escape":
      closeList();
      break;
  }
});

// ---------- Appel au service ----------
async function search(query) {
  if (controller) controller.abort();
  controller = new AbortController();

  const url = new URL(API_URL);
  url.search = new URLSearchParams({
    q: query,
    index: "address,poi",
    limit: LIMIT,
    autocomplete: 1,
  });

  setStatus("Recherche…");
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();

    results = data.features.map(toResult);
    renderList();
    setStatus(results.length ? "" : "Aucun résultat");
  } catch (error) {
    if (error.name === "AbortError") return; // requête remplacée par une plus récente
    console.error("Géocodeur :", error);
    closeList();
    setStatus("Le service de géocodage ne répond pas");
  }
}

// Les propriétés diffèrent entre adresses et POI : on les normalise
function toResult(feature) {
  const p = feature.properties;
  const first = (value) => (Array.isArray(value) ? value[0] : value);

  if (p._type === "poi") {
    const categories = Array.isArray(p.category) ? p.category : [p.category];
    const city = first(p.city);
    const postcode = first(p.postcode);
    return {
      label: p.toponym || first(p.name),
      detail: [categories[0], [postcode, city].filter(Boolean).join(" ")]
        .filter(Boolean)
        .join(" · "),
      coordinates: feature.geometry.coordinates,
      zoom: zoomForPoi(categories),
    };
  }

  return {
    label: p.label,
    detail: p.context,
    coordinates: feature.geometry.coordinates,
    zoom: zoomForAddress(p.type),
  };
}

function zoomForAddress(type) {
  switch (type) {
    case "housenumber": return 18;
    case "street":      return 16;
    case "locality":    return 15;
    case "municipality":return 13;
    default:            return 15;
  }
}

function zoomForPoi(categories) {
  if (categories.includes("région")) return 7;
  if (categories.includes("département")) return 9;
  if (categories.includes("commune")) return 13;
  return 14;
}

// ---------- Liste de résultats ----------
function renderList() {
  list.replaceChildren(
    ...results.map((result, index) => {
      const item = document.createElement("li");
      item.id = `geocoder-option-${index}`;
      item.className = "geocoder-option";
      item.setAttribute("role", "option");

      const label = document.createElement("span");
      label.className = "geocoder-label";
      label.textContent = result.label;
      item.append(label);

      if (result.detail) {
        const detail = document.createElement("span");
        detail.className = "geocoder-detail";
        detail.textContent = result.detail;
        item.append(detail);
      }

      // mousedown plutôt que click : se déclenche avant la perte de focus du champ
      item.addEventListener("mousedown", (event) => {
        event.preventDefault();
        select(index);
      });
      item.addEventListener("mousemove", () => highlight(index));
      return item;
    })
  );

  activeIndex = -1;
  list.hidden = results.length === 0;
  input.setAttribute("aria-expanded", String(!list.hidden));
  input.removeAttribute("aria-activedescendant");
}

function highlight(index) {
  if (index < 0 || index >= results.length) return;
  list.children[activeIndex]?.classList.remove("is-active");
  activeIndex = index;
  const item = list.children[activeIndex];
  item.classList.add("is-active");
  item.scrollIntoView({ block: "nearest" });
  input.setAttribute("aria-activedescendant", item.id);
}

function closeList() {
  results = [];
  activeIndex = -1;
  list.hidden = true;
  list.replaceChildren();
  input.setAttribute("aria-expanded", "false");
  input.removeAttribute("aria-activedescendant");
}

function setStatus(text) {
  status.textContent = text;
  status.hidden = text === "";
}

// ---------- Sélection d'un résultat ----------
function select(index) {
  const result = results[index];
  if (!result) return;

  input.value = result.label;
  closeList();

  geocodingCount++;
  if (FAKE_ERROR_EVERY > 0 && geocodingCount % FAKE_ERROR_EVERY === 0) {
    showFakeError();
    return;
  }

  map.flyTo({ center: result.coordinates, zoom: result.zoom });

  if (!marker) {
    marker = new maplibregl.Marker({ color: "#e8590c" });
  }
  marker.setLngLat(result.coordinates).addTo(map);
}

// ---------- Fausse erreur technique (modale au centre de la carte) ----------
const errorModal = document.getElementById("error-modal");
const errorDetails = document.getElementById("error-modal-details");
const errorClose = document.getElementById("error-modal-close");

function showFakeError() {
  // Référence d'incident aléatoire, pour faire « vrai »
  const reference = Math.random().toString(16).slice(2, 10).toUpperCase();
  const time = new Date().toLocaleTimeString("fr-FR");
  errorDetails.textContent = `Code GEO-503 · Réf. ${reference} · ${time}`;

  errorModal.hidden = false;
  errorClose.focus();
}

function hideFakeError() {
  errorModal.hidden = true;
  input.focus();
}

errorClose.addEventListener("click", hideFakeError);
errorModal.addEventListener("keydown", (event) => {
  if (event.key === "Escape") hideFakeError();
  // Le focus reste dans la modale tant qu'elle est ouverte
  if (event.key === "Tab") {
    event.preventDefault();
    errorClose.focus();
  }
});
// Un clic sur le voile (hors de la boîte) ferme aussi la modale
errorModal.addEventListener("click", (event) => {
  if (event.target === errorModal) hideFakeError();
});
