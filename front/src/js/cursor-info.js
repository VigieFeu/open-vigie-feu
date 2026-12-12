// ==========================================================
// OpenVigieFeu — coordonnées du point survolé et niveau de zoom
// Petit encart en bas à droite de la carte, au-dessus des sources.
// ==========================================================
import map from "./map.js";

const info = document.createElement("div");
info.className = "maplibregl-ctrl cursor-info";

let position = "—"; // coordonnées du point survolé

// Nombre au format français, avec un nombre fixe de décimales
function format(number, decimals) {
  return number.toLocaleString("fr-FR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function render() {
  info.textContent = `${position} · zoom ${format(map.getZoom(), 1)}`;
}

map.on("mousemove", (event) => {
  const { lat, lng } = event.lngLat;
  const ns = lat >= 0 ? "N" : "S";
  const ew = lng >= 0 ? "E" : "O";
  position = `${format(Math.abs(lat), 5)}° ${ns}, ${format(Math.abs(lng), 5)}° ${ew}`;
  render();
});

map.on("mouseout", () => {
  position = "—";
  render();
});

map.on("zoom", render);

render();
map.addControl({ onAdd: () => info, onRemove: () => info.remove() }, "bottom-right");
