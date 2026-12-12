import * as maplibregl from"https://unpkg.com/maplibre-gl@6.22.0/dist/maplibre-gl.mjs";

// Fond OpenStreetMap en tuiles vectorielles, servi par OpenFreeMap
// (gratuit, sans clé). Autres styles disponibles : "bright", "positron".
// https://openfreemap.org
const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

// Le style affiche les noms en anglais en priorité : on les remplace par
// le nom français, ou à défaut le nom local.
const LABEL_FR = ["coalesce", ["get", "name:fr"], ["get", "name"]];

function useFrenchLabels(style) {
  for (const layer of style.layers) {
    const textField = layer.layout?.["text-field"];
    if (textField && JSON.stringify(textField).includes("name_en")) {
      layer.layout["text-field"] = LABEL_FR;
    }
  }
}

// Relief : ombrage calculé à partir des tuiles d'altitude de Mapterhorn
// (données ouvertes, encodage « terrarium »). https://mapterhorn.com
function addRelief(style) {
  style.sources.mapterhorn = {
    type: "raster-dem",
    url: "https://tiles.mapterhorn.com/tilejson.json",
    encoding: "terrarium",
  };
  // Source distincte pour le relief 3D : MapLibre recommande de ne pas
  // partager la même source entre l'ombrage et le terrain.
  style.sources["mapterhorn-terrain"] = {
    type: "raster-dem",
    url: "https://tiles.mapterhorn.com/tilejson.json",
    encoding: "terrarium",
  };

  const relief = {
    id: "relief",
    type: "hillshade",
    source: "mapterhorn",
    paint: {
      "hillshade-exaggeration": 0.4,
      "hillshade-shadow-color": "#5a4a3a",
      "hillshade-highlight-color": "#ffffff",
    },
  };

  // Au-dessus de la végétation et de l'occupation du sol, sous l'eau,
  // les routes et les libellés
  const index = style.layers.findIndex((layer) => layer.id === "waterway_tunnel");
  style.layers.splice(index === -1 ? 1 : index, 0, relief);
}

// Photo aérienne : orthophotos de l'IGN (Géoplateforme, gratuit, sans clé).
// Couverture : France métropolitaine et outre-mer, jusqu'au zoom 19.
const ORTHO_URL =
  "https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0" +
  "&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/jpeg" +
  "&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}";

function addOrtho(style) {
  style.sources.ortho = {
    type: "raster",
    tiles: [ORTHO_URL],
    tileSize: 256,
    maxzoom: 19,
    attribution: '<a href="https://geoservices.ign.fr/" target="_blank" rel="noopener">© IGN</a>',
  };
  // Juste au-dessus du fond uni, masquée tant que le fond « Plan » est choisi
  const index = style.layers.findIndex((layer) => layer.type === "background");
  style.layers.splice(index + 1, 0, {
    id: "ortho",
    type: "raster",
    source: "ortho",
    layout: { visibility: "none" },
  });
}

// Couches du fond de carte, avec leur visibilité d'origine. Les couches
// ajoutées ensuite par les outils (itinéraire…) n'en font pas partie et
// restent donc affichées quel que soit le fond choisi.
const baseLayers = [];

function transformStyle(previousStyle, style) {
  useFrenchLabels(style);
  addRelief(style);
  addOrtho(style);
  baseLayers.length = 0;
  for (const layer of style.layers) {
    baseLayers.push({
      id: layer.id,
      type: layer.type,
      visibility: layer.layout?.visibility ?? "visible",
    });
  }
  return style;
}

// ---------- Vue à l'ouverture : le Var (rade de Toulon) en 3D ----------
// Vue inclinée vers le nord-ouest, de la presqu'île de Saint-Mandrier
// jusqu'à La Ciotat. Le zoom s'adapte à la largeur de la carte pour garder
// le même cadrage quelle que soit la taille de l'écran.
const INITIAL_VIEW = {
  center: [5.967, 43.128], // Toulon / La Valette-du-Var
  pitch: 67.5,             // inclinaison, en degrés
  bearing: -42.6,          // orientation : regard vers le nord-ouest
};
const INITIAL_ZOOM = 12.33;      // zoom de référence…
const INITIAL_ZOOM_WIDTH = 2576; // …pour une carte de cette largeur (px)

function initialZoom() {
  const width = document.getElementById("map").clientWidth || INITIAL_ZOOM_WIDTH;
  return INITIAL_ZOOM + Math.log2(width / INITIAL_ZOOM_WIDTH);
}

const map = new maplibregl.Map({
  container: "map",
  ...INITIAL_VIEW,
  zoom: initialZoom(),
  minZoom: 5,
  maxZoom: 19,
  maxPitch: 70, // la vue d'ouverture est inclinée à 67,5°
  canvasContextAttributes: { preserveDrawingBuffer: true }, // nécessaire pour imprimer la carte
});
map.setStyle(STYLE_URL, { transformStyle });

// ---------- Bouton « 3D » : relief en volume ----------
const TERRAIN_EXAGGERATION = 1.5; // accentuation du relief (1 = réel)
const TERRAIN_PITCH = 60;          // inclinaison de la vue en 3D, en degrés

class TerrainToggleControl {
  onAdd(map) {
    this.map = map;
    this.enabled = false;

    this.container = document.createElement("div");
    this.container.className = "maplibregl-ctrl maplibregl-ctrl-group";

    this.button = document.createElement("button");
    this.button.type = "button";
    this.button.className = "terrain-toggle";
    this.button.textContent = "3D";
    this.button.addEventListener("click", () => this.toggle());
    this.container.append(this.button);

    this.update();
    return this.container;
  }

  onRemove() {
    this.container.remove();
    this.map = undefined;
  }

  async toggle() {
    await mapReady;
    this.enabled = !this.enabled;

    if (this.enabled) {
      this.enableTerrain();
      this.map.easeTo({ pitch: TERRAIN_PITCH, duration: 1000 });
    } else {
      this.map.setTerrain(null);
      this.map.easeTo({ pitch: 0, bearing: 0, duration: 1000 });
    }
    this.update();
  }

  // Relief 3D sans animation : utilisé à l'ouverture de la page
  enableTerrain() {
    this.enabled = true;
    this.map.setTerrain({ source: "mapterhorn-terrain", exaggeration: TERRAIN_EXAGGERATION });
    this.update();
  }

  update() {
    const label = this.enabled ? "Revenir à la vue 2D" : "Afficher le relief en 3D";
    this.button.setAttribute("aria-pressed", String(this.enabled));
    this.button.setAttribute("aria-label", label);
    this.button.title = label;
  }
}

// ---------- Bouton « Imprimer » ----------
class PrintControl {
  onAdd(map) {
    this.container = document.createElement("div");
    this.container.className = "maplibregl-ctrl maplibregl-ctrl-group";

    const button = document.createElement("button");
    button.type = "button";
    button.className = "print-button";
    button.title = "Imprimer la carte";
    button.setAttribute("aria-label", button.title);
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M6 14h12v7H6z"/></svg>';
    button.addEventListener("click", () => {
      // Pendant l'impression, la carte garde sa taille à l'écran : sinon elle
      // serait redimensionnée sans avoir le temps d'être redessinée.
      const container = map.getContainer();
      const { width, height } = container.getBoundingClientRect();
      container.style.width = `${width}px`;
      container.style.height = `${height}px`;

      window.print(); // bloque jusqu'à la fermeture de la fenêtre d'impression

      container.style.width = "";
      container.style.height = "";
    });

    this.container.append(button);
    return this.container;
  }

  onRemove() {
    this.container.remove();
  }
}

// ---------- Choix du fond de carte : plan OSM ou photo aérienne ----------
// Vignettes capturées depuis la carte elle-même (côte des Calanques)
const BASEMAPS = [
  { id: "plan", label: "Plan", title: "Plan OpenStreetMap", thumbnail: "img/basemap-plan.jpg" },
  { id: "photo", label: "Photo", title: "Photo aérienne IGN", thumbnail: "img/basemap-photo.jpg" },
];

// En mode photo, seuls la photo et les libellés (noms, numéros de routes)
// du fond restent affichés ; le plan, l'ombrage et le fond uni sont masqués.
function setBasemap(basemap) {
  for (const layer of baseLayers) {
    let visibility = layer.visibility;
    if (layer.id === "ortho") {
      visibility = basemap === "photo" ? "visible" : "none";
    } else if (basemap === "photo" && layer.type !== "symbol") {
      visibility = "none";
    }
    map.setLayoutProperty(layer.id, "visibility", visibility);
  }
}

class BasemapControl {
  onAdd(map) {
    this.map = map;
    this.container = document.createElement("div");
    this.container.className = "maplibregl-ctrl basemap-switcher";
    this.container.setAttribute("role", "group");
    this.container.setAttribute("aria-label", "Fond de carte");

    this.buttons = BASEMAPS.map(({ id, label, title, thumbnail }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "basemap-option";
      button.title = title;
      button.dataset.basemap = id;

      const image = document.createElement("img");
      image.src = thumbnail;
      image.alt = "";
      const caption = document.createElement("span");
      caption.textContent = label;
      button.append(image, caption);

      button.addEventListener("click", () => this.select(id));
      this.container.append(button);
      return button;
    });

    this.current = "plan";
    this.update();
    return this.container;
  }

  onRemove() {
    this.container.remove();
    this.map = undefined;
  }

  async select(id) {
    if (id === this.current) return;
    await mapReady;
    this.current = id;
    setBasemap(id);
    this.update();
  }

  update() {
    for (const button of this.buttons) {
      button.setAttribute("aria-pressed", String(button.dataset.basemap === this.current));
    }
  }
}

// Contrôles
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
const terrainControl = new TerrainToggleControl();
map.addControl(terrainControl, "top-right");
map.addControl(new maplibregl.FullscreenControl(), "top-right");
map.addControl(new PrintControl(), "top-right");
map.addControl(new BasemapControl(), "bottom-left");

// Résolue une seule fois, quand le style de la carte est chargé :
// à attendre avant d'ajouter des sources ou des couches.
export const mapReady = new Promise((resolve) => map.once("load", resolve));

// La carte s'ouvre directement en 3D
mapReady.then(() => terrainControl.enableTerrain());

export default map;
