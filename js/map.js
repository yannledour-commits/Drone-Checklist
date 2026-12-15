// Carte pour choisir le point de décollage à l'avance.
// Fonds IGN (photo aérienne ou plan) et calque officiel des restrictions drones,
// servis par la Géoplateforme (gratuit, sans clé). Leaflet est inclus dans /vendor
// et chargé seulement quand on ouvre la carte.

const WMTS = 'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&STYLE=normal&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}';
const LAYERS = {
  photo: `${WMTS}&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&FORMAT=image/jpeg&TILEMATRIXSET=PM`,
  plan: `${WMTS}&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&FORMAT=image/png&TILEMATRIXSET=PM`,
  zones: `${WMTS}&LAYER=TRANSPORTS.DRONES.RESTRICTIONS&FORMAT=image/png&TILEMATRIXSET=PM_3_15`,
};
const ATTRIB = '© IGN – Géoplateforme · Restrictions drones DGAC';

let loading = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = './vendor/leaflet/leaflet.css';
    document.head.appendChild(css);
    const s = document.createElement('script');
    s.src = './vendor/leaflet/leaflet.js';
    s.onload = () => (window.L ? resolve(window.L) : reject(new Error('module de carte invalide')));
    s.onerror = () => { loading = null; reject(new Error(navigator.onLine ? 'le module de carte (vendor/leaflet) n’a pas pu être chargé' : 'pas de réseau')); };
    document.head.appendChild(s);
  });
  return loading;
}

// La carte vit dans un élément qui survit aux réaffichages de la page :
// on le replace dans l'emplacement prévu à chaque rendu.
const state = { el: null, map: null, L: null, marker: null, circle: null, base: null, baseName: 'photo', zones: null, onPick: null, key: '' };

function pinIcon(L, kind) {
  return L.divIcon({ className: `pin ${kind}`, html: '<span></span>', iconSize: [28, 28], iconAnchor: [14, 28] });
}

/**
 * Monte la carte dans `slot`.
 * point : point de décollage validé ({lat, lon}) ou null ; pending : point touché pas encore validé.
 * onPick(lat, lon) : appelé quand on touche la carte ou qu'on déplace l'épingle.
 */
export async function mountMap(slot, { point, pending, center, radius = 500, base, onPick }) {
  const L = await loadLeaflet();
  state.L = L;
  state.onPick = onPick;
  if (!state.el) {
    state.el = document.createElement('div');
    state.el.className = 'map';
    slot.appendChild(state.el);
    state.map = L.map(state.el, { zoomControl: true, attributionControl: true, tap: true });
    state.map.attributionControl.setPrefix(false);
    state.zones = L.tileLayer(LAYERS.zones, { minZoom: 3, maxZoom: 19, maxNativeZoom: 15, opacity: 0.55, attribution: ATTRIB });
    state.map.on('click', (e) => state.onPick && state.onPick(e.latlng.lat, e.latlng.lng));
  } else if (state.el.parentNode !== slot) {
    slot.appendChild(state.el);
  }
  setBase(base || state.baseName);
  if (!state.map.hasLayer(state.zones)) state.zones.addTo(state.map);

  const show = pending || point;
  const key = `${point ? `${point.lat},${point.lon}` : ''}|${pending ? `${pending.lat},${pending.lon}` : ''}`;
  if (state.marker) { state.marker.remove(); state.marker = null; }
  if (state.circle) { state.circle.remove(); state.circle = null; }
  if (point) state.circle = L.circle([point.lat, point.lon], { radius, color: '#ff7a3d', weight: 1.5, fillOpacity: 0.04, interactive: false }).addTo(state.map);
  if (show) {
    state.marker = L.marker([show.lat, show.lon], { draggable: true, icon: pinIcon(L, pending ? 'pending' : 'set') }).addTo(state.map);
    state.marker.on('dragend', () => { const p = state.marker.getLatLng(); state.onPick && state.onPick(p.lat, p.lng); });
  }
  if (key !== state.key) {
    state.key = key;
    if (show) state.map.setView([show.lat, show.lon], Math.max(state.map.getZoom() || 0, 16), { animate: false });
    else if (center) state.map.setView([center.lat, center.lon], center.zoom || 13, { animate: false });
    else state.map.setView([46.6, 2.4], 6, { animate: false });
  }
  setTimeout(() => state.map.invalidateSize(), 0);
}

export function setBase(name) {
  if (!state.map) { state.baseName = name; return; }
  if (state.base && state.baseName === name && state.map.hasLayer(state.base)) return;
  if (state.base) state.base.remove();
  state.baseName = name;
  state.base = state.L.tileLayer(LAYERS[name] || LAYERS.photo, { maxZoom: 19, attribution: ATTRIB }).addTo(state.map);
  state.base.bringToBack();
}

export function mapBase() {
  return state.baseName;
}
