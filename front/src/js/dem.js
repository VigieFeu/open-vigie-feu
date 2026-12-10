// ==========================================================
// OpenVigieFeu — lecture des altitudes dans les tuiles Mapterhorn
// (modèle numérique de terrain ouvert, encodage « terrarium »).
// Utilisé par le profil altimétrique et l'outil Coordonnées / DFCI.
// ==========================================================

const DEM_URL = "https://tiles.mapterhorn.com/{z}/{x}/{y}.webp";
const DEM_TILE_SIZE = 512;
const DEM_MAX_ZOOM = 14;   // ~7 m par pixel en France : largement suffisant
const MAX_TILES = 24;      // on baisse le zoom si le tracé demande plus de tuiles

// Altitude (m) d'un point [lng, lat], ou null si aucune donnée.
// Si la tuile la plus fine manque (hors de France notamment), on
// essaie des niveaux de zoom moins détaillés.
export async function elevationAt(lngLat) {
  for (const zoom of [DEM_MAX_ZOOM, 12, 10]) {
    const sample = { lngLat, elevation: null };
    await readSamples([sample], zoom);
    if (sample.elevation !== null) return sample.elevation;
  }
  return null;
}

// Remplit sample.elevation pour une liste de { lngLat } (null si absente)
export async function readElevations(samples) {
  await readSamples(samples, chooseZoom(samples));
}

const tileCache = new Map();

async function readSamples(samples, zoom) {
  await Promise.all(
    samples.map(async (sample) => {
      const { tileX, tileY, px, py } = project(sample.lngLat, zoom);
      const pixels = await loadTile(zoom, tileX, tileY);
      if (!pixels) return; // tuile absente : pas d'altitude pour ce point
      const i = (py * DEM_TILE_SIZE + px) * 4;
      // Encodage terrarium : altitude = R × 256 + G + B / 256 − 32768
      sample.elevation = pixels[i] * 256 + pixels[i + 1] + pixels[i + 2] / 256 - 32768;
    })
  );
}

// Zoom le plus fin possible sans dépasser MAX_TILES tuiles à charger
function chooseZoom(samples) {
  for (let z = DEM_MAX_ZOOM; z > 0; z--) {
    const tiles = new Set(samples.map((s) => {
      const { tileX, tileY } = project(s.lngLat, z);
      return `${tileX}/${tileY}`;
    }));
    if (tiles.size <= MAX_TILES) return z;
  }
  return 0;
}

// Coordonnées → tuile et pixel (projection Web Mercator)
function project([lng, lat], zoom) {
  const scale = DEM_TILE_SIZE * 2 ** zoom;
  const sin = Math.sin((lat * Math.PI) / 180);
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale;
  const tileX = Math.floor(x / DEM_TILE_SIZE);
  const tileY = Math.floor(y / DEM_TILE_SIZE);
  return {
    tileX,
    tileY,
    px: Math.min(DEM_TILE_SIZE - 1, Math.floor(x - tileX * DEM_TILE_SIZE)),
    py: Math.min(DEM_TILE_SIZE - 1, Math.floor(y - tileY * DEM_TILE_SIZE)),
  };
}

// Télécharge une tuile et renvoie ses pixels RGBA (mise en cache)
function loadTile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (!tileCache.has(key)) {
    const url = DEM_URL.replace("{z}", z).replace("{x}", x).replace("{y}", y);
    tileCache.set(key, (async () => {
      const response = await fetch(url);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`HTTP ${response.status} sur ${url}`);
      const bitmap = await createImageBitmap(await response.blob());
      const canvas = new OffscreenCanvas(DEM_TILE_SIZE, DEM_TILE_SIZE);
      const context = canvas.getContext("2d", { willReadFrequently: true });
      context.drawImage(bitmap, 0, 0);
      return context.getImageData(0, 0, DEM_TILE_SIZE, DEM_TILE_SIZE).data;
    })().catch((error) => {
      tileCache.delete(key); // permet de réessayer plus tard
      throw error;
    }));
  }
  return tileCache.get(key);
}

