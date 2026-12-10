// ==========================================================
// OpenVigieFeu — calculs géographiques communs
// Coordonnées en [lng, lat] (degrés), résultats en mètres / m².
// Calculs sur une Terre sphérique : écart de l'ordre de 0,5 % au plus
// par rapport à l'ellipsoïde, suffisant pour de la mesure à l'écran.
// ==========================================================

const EARTH_RADIUS = 6371008.8; // rayon moyen de la Terre, en mètres
const RAD = Math.PI / 180;

// Distance entre deux points (formule de haversine)
export function distance([lng1, lat1], [lng2, lat2]) {
  const dLat = (lat2 - lat1) * RAD;
  const dLng = (lng2 - lng1) * RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(a));
}

// Longueur d'une ligne brisée
export function lineLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += distance(points[i - 1], points[i]);
  return total;
}

// Périmètre d'un polygone (le dernier côté referme la forme)
export function perimeter(points) {
  if (points.length < 3) return lineLength(points);
  return lineLength(points) + distance(points.at(-1), points[0]);
}

// Superfiicie d'un polygone sur la sphère (méthode de l'excès sphérique,
// comme turf.js). Le polygone est refermé automatiquement.
export function polygonArea(points) {
  const n = points.length;
  if (n < 3) return 0;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const [lng1] = points[i];
    const [, lat2] = points[(i + 1) % n];
    const [lng3] = points[(i + 2) % n];
    total += (lng3 - lng1) * RAD * Math.sin(lat2 * RAD);
  }
  return Math.abs((total * EARTH_RADIUS * EARTH_RADIUS) / 2);
}

// ---------- Mise en forme (français) ----------
const fr = (value, digits) => value.toLocaleString("fr-FR", { maximumFractionDigits: digits });

export function formatLength(meters) {
  if (meters < 1000) return `${fr(meters, meters < 10 ? 1 : 0)} m`;
  return `${fr(meters / 1000, meters < 100000 ? 2 : 1)} km`;
}

// m² en dessous d'un hectare, puis hectares, puis km² au-delà de 100 ha
export function formatArea(squareMeters) {
  if (squareMeters < 10000) return `${fr(squareMeters, 0)} m²`;
  if (squareMeters < 1000000) return `${fr(squareMeters / 10000, 2)} ha`;
  return `${fr(squareMeters / 1000000, 2)} km²`;
}
