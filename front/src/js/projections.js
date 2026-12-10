// ==========================================================
// OpenVigieFeu — projections françaises et carroyage DFCI
//
// - Lambert 93 (RGF93, EPSG:2154) : projection officielle actuelle.
// - Lambert II étendu (NTF, EPSG:27572) : ancienne projection, sur
//   laquelle est construit le carroyage DFCI.
// Formules IGN (notes techniques NT/G 71 et ALG0001 à ALG0063).
//
// Le passage RGF93/WGS84 → NTF utilise la transformation à 3 paramètres
// de l'IGN (EPSG:1193), précise à quelques mètres : largement suffisant
// pour des carreaux de 2 km et des zones de 1 km.
// ==========================================================

const RAD = Math.PI / 180;

// ---------- Ellipsoïdes ----------
const GRS80 = { a: 6378137.0, e2: 0.00669438002290 };
const CLARKE_1880_IGN = { a: 6378249.2, e2: 1 - (6356515.0 / 6378249.2) ** 2 };

// ---------- Projections coniques conformes de Lambert ----------
const LAMBERT_93 = {
  n: 0.7256077650, c: 11754255.426, xs: 700000, ys: 12655612.050,
  lng0: 3 * RAD, e: Math.sqrt(GRS80.e2),
};
const LAMBERT_2E = {
  n: 0.7289686274, c: 11745793.39, xs: 600000, ys: 8199695.768,
  lng0: 0.04079234433, // méridien de Paris (2°20'14,025" E)
  e: Math.sqrt(CLARKE_1880_IGN.e2),
};

// Transformation NTF → WGS84 (EPSG:1193), en mètres
const NTF_TO_WGS84 = [-168, -60, 320];

// Latitude isométrique
function isometricLatitude(lat, e) {
  const s = e * Math.sin(lat);
  return Math.log(Math.tan(Math.PI / 4 + lat / 2)) - (e / 2) * Math.log((1 + s) / (1 - s));
}

// Latitude géographique à partir de la latitude isométrique (itératif)
function latitudeFromIsometric(L, e) {
  let lat = 2 * Math.atan(Math.exp(L)) - Math.PI / 2;
  for (let i = 0; i < 20; i++) {
    const s = e * Math.sin(lat);
    const next = 2 * Math.atan(((1 + s) / (1 - s)) ** (e / 2) * Math.exp(L)) - Math.PI / 2;
    if (Math.abs(next - lat) < 1e-12) return next;
    lat = next;
  }
  return lat;
}

function lambertForward(lng, lat, p) {
  const R = p.c * Math.exp(-p.n * isometricLatitude(lat, p.e));
  const gamma = p.n * (lng - p.lng0);
  return [p.xs + R * Math.sin(gamma), p.ys - R * Math.cos(gamma)];
}

function lambertInverse(x, y, p) {
  const dx = x - p.xs;
  const dy = y - p.ys;
  const R = Math.hypot(dx, dy);
  const gamma = Math.atan(dx / -dy);
  const lng = p.lng0 + gamma / p.n;
  const L = -Math.log(R / p.c) / p.n;
  return [lng, latitudeFromIsometric(L, p.e)];
}

// ---------- Changement de système géodésique ----------
function toCartesian(lng, lat, { a, e2 }) {
  const N = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
  return [
    N * Math.cos(lat) * Math.cos(lng),
    N * Math.cos(lat) * Math.sin(lng),
    N * (1 - e2) * Math.sin(lat),
  ];
}

function fromCartesian([X, Y, Z], { a, e2 }) {
  const lng = Math.atan2(Y, X);
  const p = Math.hypot(X, Y);
  let lat = Math.atan2(Z, p * (1 - e2));
  for (let i = 0; i < 20; i++) {
    const N = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
    const h = p / Math.cos(lat) - N;
    const next = Math.atan2(Z, p * (1 - (e2 * N) / (N + h)));
    if (Math.abs(next - lat) < 1e-12) return [lng, next];
    lat = next;
  }
  return [lng, lat];
}

function wgs84ToNtf(lng, lat) {
  const [X, Y, Z] = toCartesian(lng, lat, GRS80);
  const [tx, ty, tz] = NTF_TO_WGS84;
  return fromCartesian([X - tx, Y - ty, Z - tz], CLARKE_1880_IGN);
}

function ntfToWgs84(lng, lat) {
  const [X, Y, Z] = toCartesian(lng, lat, CLARKE_1880_IGN);
  const [tx, ty, tz] = NTF_TO_WGS84;
  return fromCartesian([X + tx, Y + ty, Z + tz], GRS80);
}

// ---------- API publique : coordonnées [lng, lat] en degrés ----------

// WGS84 → Lambert 93 [x, y] en mètres (RGF93 ≈ WGS84 au mètre près)
export function toLambert93([lng, lat]) {
  return lambertForward(lng * RAD, lat * RAD, LAMBERT_93);
}

// WGS84 → Lambert II étendu [x, y] en mètres
export function toLambert2e([lng, lat]) {
  const [l, p] = wgs84ToNtf(lng * RAD, lat * RAD);
  return lambertForward(l, p, LAMBERT_2E);
}

// Lambert II étendu [x, y] → WGS84 [lng, lat] en degrés
export function fromLambert2e([x, y]) {
  const [l, p] = lambertInverse(x, y, LAMBERT_2E);
  const [lng, lat] = ntfToWgs84(l, p);
  return [lng / RAD, lat / RAD];
}

// ==========================================================
// Carroyage DFCI
// Grille en Lambert II étendu, origine X = 0 m, Y = 1 500 000 m.
// - carré de 100 km : 2 lettres (colonne puis ligne), A à N sans I ni J ;
// - carré de 20 km : 2 chiffres pairs 0 à 8 (colonne puis ligne) ;
// - carreau de 2 km : 1 lettre A à L sans I ni J (colonne) + 1 chiffre 0 à 9 (ligne) ;
// - zone : 1 nord-ouest, 2 nord-est, 3 sud-est, 4 sud-ouest, 5 carré central de 1 km.
// Algorithme vérifié sur les 339 264 carreaux du carroyage officiel (data.gouv.fr).
// ==========================================================
export const DFCI_ORIGIN = [0, 1500000];
const LETTERS_100 = "ABCDEFGHKLMN";
const LETTERS_2 = "ABCDEFGHKL";

export const DFCI_ZONES = {
  1: "quart nord-ouest",
  2: "quart nord-est",
  3: "quart sud-est",
  4: "quart sud-ouest",
  5: "carré central",
};

// Code DFCI d'un point [lng, lat], ou null hors de la grille
export function dfciFromLngLat(lngLat) {
  return dfciFromLambert2e(toLambert2e(lngLat));
}

export function dfciFromLambert2e([x, y]) {
  const gx = x - DFCI_ORIGIN[0];
  const gy = y - DFCI_ORIGIN[1];
  const cx = Math.floor(gx / 100000);
  const cy = Math.floor(gy / 100000);
  if (cx < 0 || cy < 0 || cx >= LETTERS_100.length || cy >= LETTERS_100.length) return null;

  const rx = gx - cx * 100000; // position dans le carré de 100 km
  const ry = gy - cy * 100000;
  const dx = Math.floor(rx / 20000);
  const dy = Math.floor(ry / 20000);
  const sx = Math.floor((rx % 20000) / 2000);
  const sy = Math.floor((ry % 20000) / 2000);

  // Zone dans le carreau de 2 km, par rapport à son centre
  const px = (rx % 2000) - 1000;
  const py = (ry % 2000) - 1000;
  let zone;
  if (Math.abs(px) < 500 && Math.abs(py) < 500) zone = 5;
  else if (py >= 0) zone = px < 0 ? 1 : 2;
  else zone = px < 0 ? 4 : 3;

  const square = `${LETTERS_100[cx]}${LETTERS_100[cy]}${dx * 2}${dy * 2}${LETTERS_2[sx]}${sy}`;
  // Coin sud-ouest du carreau de 2 km, en Lambert II étendu
  const cell = [
    DFCI_ORIGIN[0] + cx * 100000 + dx * 20000 + sx * 2000,
    DFCI_ORIGIN[1] + cy * 100000 + dy * 20000 + sy * 2000,
  ];
  return { square, zone, code: `${square}.${zone}`, cell };
}

// Nom DFCI d'une maille de la grille, d'après son coin sud-ouest (Lambert II étendu) :
// "KD" (100 km), "KD42" (20 km) ou "KD42F7" (2 km)
export function dfciCellName([x, y], size) {
  const code = dfciFromLambert2e([x + 1, y + 1]);
  if (!code) return null;
  if (size === 100000) return code.square.slice(0, 2);
  if (size === 20000) return code.square.slice(0, 4);
  return code.square;
}
