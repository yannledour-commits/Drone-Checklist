// Données externes : lieu, altitude du terrain, relief, météo.
// Sources gratuites et sans clé : Open-Meteo (météo, altitude, recherche de lieux)
// et la Géoplateforme de l'IGN (nom du lieu à partir d'une position GPS, et carte
// officielle des restrictions drones « Restrictions UAS catégorie ouverte », IGN/DGAC).
// Les résultats sont gardés dans la sortie pour rester disponibles hors ligne.

export const MAX_GUSTS_KMH = 38; // Mini 5 Pro : 10,7 m/s

const OM = 'https://api.open-meteo.com/v1';
const GEO = 'https://geocoding-api.open-meteo.com/v1/search';
const IGN_REVERSE = 'https://data.geopf.fr/geocodage/reverse';
const IGN_SEARCH = 'https://data.geopf.fr/geocodage/search';
const IGN_WFS = 'https://data.geopf.fr/wfs/ows';
const ZONES_LAYER = 'TRANSPORTS.DRONES.RESTRICTIONS:carte_restriction_drones_lf';
export const ZONE_SOURCE = 'Carte officielle des restrictions drones (DGAC, diffusée par l’IGN / Géoportail)';
export const ZONE_RADIUS = 500; // m : même rayon que le relief

// ---------- Fonctions pures (testées) ----------

/** Lien Géoportail centré sur le lieu, avec la carte des restrictions drones. */
export function geoportailUrl(lat, lon, zoom = 14) {
  if (lat == null || lon == null) return 'https://www.geoportail.gouv.fr/donnees/restrictions-uas-categorie-ouverte-et-aeromodelisme';
  const layers = 'l0=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2::GEOPORTAIL:OGC:WMTS(1)&l1=TRANSPORTS.DRONES.RESTRICTIONS::GEOPORTAIL:OGC:WMTS(0.8)';
  return `https://www.geoportail.gouv.fr/carte?c=${Number(lon).toFixed(5)},${Number(lat).toFixed(5)}&z=${zoom}&${layers}&permalink=yes`;
}

/** Points autour du lieu (centre + 2 cercles × 8 directions) pour mesurer le relief. */
export function reliefPoints(lat, lon, radii = [250, 500]) {
  const pts = [[lat, lon]];
  const dLat = 1 / 111320;
  const dLon = 1 / (111320 * Math.cos((lat * Math.PI) / 180));
  for (const r of radii) {
    for (let k = 0; k < 8; k += 1) {
      const a = (k * Math.PI) / 4;
      pts.push([lat + r * Math.cos(a) * dLat, lon + r * Math.sin(a) * dLon]);
    }
  }
  return pts;
}

/**
 * Relief autour du point de décollage (premier point = centre).
 * drop = de combien le terrain descend sous le point de décollage :
 * au-dessus du point le plus bas, le drone est à (hauteur affichée + drop) du sol.
 */
export function reliefStats(elevations, radius = 500) {
  const e = elevations.map(Number).filter((n) => Number.isFinite(n));
  if (!e.length) return null;
  const takeoff = e[0];
  const min = Math.min(...e);
  const max = Math.max(...e);
  const drop = Math.round(takeoff - min);
  return {
    radius,
    takeoff: Math.round(takeoff),
    min: Math.round(min),
    max: Math.round(max),
    drop,
    rise: Math.round(max - takeoff),
    heightLimit: Math.max(0, 120 - Math.max(0, drop)),
  };
}

/**
 * Lit le champ « limite » de la carte officielle :
 * « Vol interdit * » ou « Hauteur maximale de vol de 30 m * ».
 */
export function parseZoneLimit(limite) {
  const t = String(limite || '');
  if (/vol interdit/i.test(t)) return { kind: 'forbidden', max: 0 };
  const m = t.match(/hauteur\s+maximale[^0-9]*(\d+)\s*m/i);
  if (m) return { kind: 'height', max: Number(m[1]) };
  return { kind: 'other', max: null };
}

function zoneList(features) {
  const seen = new Set();
  const out = [];
  for (const f of features || []) {
    const p = f.properties || {};
    const key = `${p.limite}|${p.remarque}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id: f.id, label: String(p.limite || 'Zone réglementée').replace(/\s*\*\s*$/, ''), remark: p.remarque || '', ...parseZoneLimit(p.limite) });
  }
  return out.sort((a, b) => (a.max ?? 999) - (b.max ?? 999));
}

/**
 * Résumé des zones : celles qui contiennent le point de décollage (here) et
 * celles à moins de `radius` mètres (near, sans doublon avec here).
 * maxHeight = la plus petite « hauteur maximale » rencontrée (120 m si aucune) ;
 * les zones « vol interdit » sont signalées à part (elles visent souvent
 * l'espace public en agglomération ou le cœur d'un aérodrome).
 */
export function zoneSummary(hereFeatures, nearFeatures, radius = ZONE_RADIUS) {
  const here = zoneList(hereFeatures);
  const ids = new Set(here.map((z) => `${z.label}|${z.remark}`));
  const near = zoneList(nearFeatures).filter((z) => !ids.has(`${z.label}|${z.remark}`));
  const heights = [...here, ...near].filter((z) => z.kind === 'height').map((z) => z.max);
  return {
    radius,
    here,
    near,
    maxHeight: Math.min(120, ...heights),
    forbiddenHere: here.some((z) => z.kind === 'forbidden'),
    forbiddenNear: near.some((z) => z.kind === 'forbidden'),
    source: ZONE_SOURCE,
  };
}

/** Limite de hauteur à régler dans DJI Fly : la plus basse entre la zone et le relief. */
export function recommendedHeight(relief, zones) {
  const r = relief ? relief.heightLimit : 120;
  const z = zones ? zones.maxHeight : 120;
  return { value: Math.min(r, z), by: z < r ? 'zone' : relief && r < 120 ? 'relief' : 'none' };
}

/** Niveau de vent : ok (vert), watch (orange), bad (rouge). */
export function windLevel(gustKmh) {
  const g = Number(gustKmh);
  if (!Number.isFinite(g)) return 'ok';
  if (g > MAX_GUSTS_KMH) return 'bad';
  if (g > 25) return 'watch';
  return 'ok';
}

const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
export function windDir(deg) {
  if (deg == null || !Number.isFinite(Number(deg))) return '';
  return DIRS[Math.round(Number(deg) / 45) % 8];
}

/** Heures d'une journée à partir de la réponse Open-Meteo (heure locale du lieu). */
export function hoursForDay(forecast, day) {
  const h = forecast && forecast.hourly;
  if (!h || !h.time) return [];
  const out = [];
  h.time.forEach((t, i) => {
    if (!t.startsWith(day)) return;
    out.push({
      time: t,
      hour: Number(t.slice(11, 13)),
      wind: h.wind_speed_10m?.[i],
      gusts: h.wind_gusts_10m?.[i],
      wind120: h.wind_speed_120m?.[i],
      dir: h.wind_direction_10m?.[i],
      temp: h.temperature_2m?.[i],
      rain: h.precipitation?.[i],
      rainProb: h.precipitation_probability?.[i],
      clouds: h.cloud_cover?.[i],
      visibility: h.visibility?.[i],
    });
  });
  return out;
}

/** Lever et coucher du soleil (HH:MM) pour un jour donné. */
export function sunForDay(forecast, day) {
  const d = forecast && forecast.daily;
  if (!d || !d.time) return {};
  const i = d.time.indexOf(day);
  if (i < 0) return {};
  return { sunrise: (d.sunrise?.[i] || '').slice(11, 16), sunset: (d.sunset?.[i] || '').slice(11, 16) };
}

/** Valeurs à reporter dans la fiche météo de la sortie pour l'heure choisie. */
export function weatherAt(forecast, day, hour) {
  const hours = hoursForDay(forecast, day);
  const h = hours.find((x) => x.hour === Number(hour));
  if (!h) return null;
  const round = (v) => (v == null ? '' : Math.round(v * 10) / 10);
  return {
    wind: round(h.wind),
    gusts: round(h.gusts),
    wind120: round(h.wind120),
    dir: windDir(h.dir),
    rain: round(h.rain),
    rainProb: h.rainProb ?? '',
    temp: round(h.temp),
    clouds: h.clouds ?? '',
    ...sunForDay(forecast, day),
  };
}

// ---------- Appels réseau ----------

async function getJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Service indisponible (${r.status})`);
  return r.json();
}

/** Résultat de la recherche IGN (adresse précise ou lieu-dit, monument, site…). */
export function ignPlace(f) {
  const p = f.properties || {};
  const [lon, lat] = (f.geometry && f.geometry.coordinates) || [];
  const first = (v) => (Array.isArray(v) ? v[0] : v) || '';
  if (p._type === 'poi') {
    const cat = first(p.category);
    const label = cat === 'administratif' ? 'Commune' : cat && cat.charAt(0).toUpperCase() + cat.slice(1);
    return { name: first(p.name) || p.toponym || '', detail: [label, first(p.city), first(p.postcode)].filter(Boolean).join(' · '), lat, lon, kind: 'lieu' };
  }
  return { name: p.label || p.name || '', detail: p.type === 'municipality' ? 'Commune' : p.type === 'street' ? 'Rue' : 'Adresse', lat, lon, kind: 'adresse' };
}

/**
 * Recherche d'un lieu : adresses précises et lieux nommés (château, église, site…)
 * avec la Géoplateforme IGN ; les communes du monde entier avec Open-Meteo en secours.
 */
export async function searchPlaces(query) {
  const out = [];
  try {
    const data = await getJson(`${IGN_SEARCH}?q=${encodeURIComponent(query)}&index=address,poi&limit=8`);
    const seen = new Set();
    for (const f of data.features || []) {
      const p = ignPlace(f);
      const k = `${p.name}|${p.detail}`;
      if (!p.name || p.lat == null || seen.has(k)) continue;
      seen.add(k);
      out.push(p);
    }
  } catch (e) { /* on tente Open-Meteo */ }
  if (out.length >= 3) return out.slice(0, 8);
  try {
    const data = await getJson(`${GEO}?name=${encodeURIComponent(query)}&count=6&language=fr&format=json`);
    for (const r of data.results || []) {
      out.push({ name: r.name, detail: [r.admin2, r.admin1, r.country_code !== 'FR' ? r.country : ''].filter(Boolean).join(', '), lat: r.latitude, lon: r.longitude, elevation: r.elevation, kind: 'commune' });
    }
  } catch (e) {
    if (!out.length) throw e;
  }
  return out.slice(0, 8);
}

/** Distance en mètres entre deux points (formule de haversine). */
export function distanceM(a, b) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

export async function reverseName(lat, lon) {
  try {
    const data = await getJson(`${IGN_REVERSE}?lat=${lat}&lon=${lon}&limit=1`);
    const p = data.features && data.features[0] && data.features[0].properties;
    return p ? (p.city ? `${p.name && p.name !== p.city ? `${p.name}, ` : ''}${p.city}` : p.label) : '';
  } catch (e) {
    return '';
  }
}

export async function fetchRelief(lat, lon) {
  const pts = reliefPoints(lat, lon);
  const url = `${OM}/elevation?latitude=${pts.map((p) => p[0].toFixed(5)).join(',')}&longitude=${pts.map((p) => p[1].toFixed(5)).join(',')}`;
  const data = await getJson(url);
  return reliefStats(data.elevation || []);
}

function zonesUrl(filter) {
  const q = `SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=${ZONES_LAYER}&OUTPUTFORMAT=application/json&COUNT=50&PROPERTYNAME=limite,remarque`;
  return `${IGN_WFS}?${q}&CQL_FILTER=${encodeURIComponent(filter)}`;
}

/** Interroge la carte officielle au point (latitude puis longitude) et dans un rayon. */
export async function fetchZones(lat, lon, radius = ZONE_RADIUS) {
  const pt = `POINT(${Number(lat).toFixed(6)} ${Number(lon).toFixed(6)})`;
  const [here, near] = await Promise.all([
    getJson(zonesUrl(`INTERSECTS(geom,${pt})`)),
    getJson(zonesUrl(`DWITHIN(geom,${pt},${radius},meters)`)),
  ]);
  return { ...zoneSummary(here.features, near.features, radius), lat, lon, fetchedAt: new Date().toISOString() };
}

export async function fetchForecast(lat, lon) {
  const hourly = 'temperature_2m,precipitation,precipitation_probability,cloud_cover,visibility,wind_speed_10m,wind_gusts_10m,wind_direction_10m,wind_speed_120m';
  const url = `${OM}/forecast?latitude=${lat}&longitude=${lon}&hourly=${hourly}&daily=sunrise,sunset&timezone=auto&forecast_days=16`;
  const data = await getJson(url);
  return { hourly: data.hourly, daily: data.daily, timezone: data.timezone, fetchedAt: new Date().toISOString() };
}

export async function fetchNow(lat, lon) {
  const cur = 'temperature_2m,precipitation,wind_speed_10m,wind_gusts_10m,wind_direction_10m,cloud_cover';
  const data = await getJson(`${OM}/forecast?latitude=${lat}&longitude=${lon}&current=${cur}&timezone=auto`);
  const c = data.current || {};
  return {
    at: new Date().toISOString(),
    wind: c.wind_speed_10m, gusts: c.wind_gusts_10m, dir: windDir(c.wind_direction_10m),
    temp: c.temperature_2m, rain: c.precipitation, clouds: c.cloud_cover,
  };
}

export function gpsPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('GPS non disponible sur cet appareil.')); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => reject(new Error(e.code === 1 ? 'Accès à la position refusé.' : 'Position introuvable.')),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  });
}
