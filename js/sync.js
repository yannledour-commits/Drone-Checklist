// Synchronisation entre appareils (iPad, iPhone, PC) par Dropbox.
// Connexion OAuth « PKCE » faite dans le navigateur, sans serveur ni secret :
// l'app n'a accès qu'à son propre dossier (Dropbox › Applications › nom de l'app).
// Le jeton reste sur l'appareil (stockage local séparé, jamais dans les sauvegardes).

import { defaultState, getState, onLocalChange, replaceState } from './store.js';

// Clé de l'app Dropbox (publique : elle identifie l'app, ce n'est pas un secret).
// Peut aussi être saisie dans Réglages.
export const DROPBOX_APP_KEY = 'bsds1x9n47khdox';

const KEY = 'drone-checklist/dropbox';
const FILE = '/drone-checklist.json';
const COLLECTIONS = ['outings', 'drones', 'batteries', 'customItems'];
const SINGLES = ['pilot', 'settings'];

// ---------- Fusion (fonctions pures, testées) ----------

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Fusion à trois voies : `base` est l'état au dernier échange réussi.
 * Pour chaque élément (sortie, drone, batterie…) : si un seul appareil l'a modifié,
 * sa version gagne ; si les deux l'ont modifié, la modification la plus récente gagne.
 * Sans base (premier échange), on additionne, et une valeur par défaut ne remplace
 * jamais une valeur saisie.
 */
export function mergeStates(base, local, remote) {
  if (!remote) return { state: local, conflicts: 0 };
  const localNewer = String(local.modifiedAt || '') >= String(remote.modifiedAt || '');
  const defaults = defaultState();
  let conflicts = 0;
  const pick = (b, l, r, def) => {
    if (same(l, r)) return l;
    if (base) {
      if (same(l, b)) return r;
      if (same(r, b)) return l;
    } else if (def !== undefined) {
      if (same(l, def)) return r;
      if (same(r, def)) return l;
    }
    conflicts += 1;
    return localNewer ? l : r;
  };
  const out = { ...remote, ...local };
  for (const k of SINGLES) out[k] = pick(base && base[k], local[k], remote[k], defaults[k]);
  for (const k of COLLECTIONS) {
    const byId = (arr) => new Map((arr || []).map((x) => [x.id, x]));
    const B = byId(base && base[k]);
    const L = byId(local[k]);
    const R = byId(remote[k]);
    const D = byId(defaults[k]);
    const ids = [...new Set([...L.keys(), ...R.keys()])];
    const list = [];
    for (const id of ids) {
      const l = L.get(id);
      const r = R.get(id);
      if (base) {
        const b = B.get(id);
        // Supprimé d'un côté, inchangé de l'autre : on supprime.
        if (!l && b && same(r, b)) continue;
        if (!r && b && same(l, b)) continue;
      }
      if (!l) { list.push(r); continue; }
      if (!r) { list.push(l); continue; }
      list.push(pick(B.get(id), l, r, D.get(id)));
    }
    // Ordre : celui de l'appareil local, puis les nouveaux venus.
    const order = (local[k] || []).map((x) => x.id);
    list.sort((a, b) => {
      const ia = order.indexOf(a.id); const ib = order.indexOf(b.id);
      return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib);
    });
    out[k] = list;
  }
  out.modifiedAt = [local.modifiedAt, remote.modifiedAt].filter(Boolean).sort().pop() || '';
  return { state: out, conflicts };
}

/** Compare deux états sans tenir compte des champs propres à chaque appareil. */
export function sameContent(a, b) {
  const strip = (s) => { const { lastBackupAt, modifiedAt, ...rest } = s || {}; return rest; };
  return same(strip(a), strip(b));
}

// ---------- PKCE ----------

function b64url(bytes) {
  let s = '';
  bytes.forEach((b) => { s += String.fromCharCode(b); });
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function pkcePair() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: b64url(new Uint8Array(digest)) };
}

// ---------- Stockage du lien Dropbox (sur l'appareil seulement) ----------

function cfg() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; }
}
function saveCfg(c) {
  localStorage.setItem(KEY, JSON.stringify(c));
}

const status = { busy: false, error: '', listeners: new Set() };
function notify() { status.listeners.forEach((f) => f()); }
export function onSyncStatus(fn) { status.listeners.add(fn); }

export function syncInfo() {
  const c = cfg();
  return {
    appKey: c.appKey || DROPBOX_APP_KEY,
    connected: Boolean(c.refreshToken),
    lastSyncAt: c.lastSyncAt || '',
    busy: status.busy,
    error: status.error,
  };
}

export function setAppKey(key) {
  saveCfg({ ...cfg(), appKey: String(key || '').trim() });
  notify();
}

const redirectUri = () => `${location.origin}${location.pathname}`;

/** Ouvre la page Dropbox d'autorisation. */
export async function connectDropbox() {
  const appKey = syncInfo().appKey;
  if (!appKey) throw new Error('Saisissez d’abord la clé de l’app Dropbox (App key).');
  const { verifier, challenge } = await pkcePair();
  sessionStorage.setItem(`${KEY}/verifier`, verifier);
  sessionStorage.setItem(`${KEY}/return`, location.hash || '#/reglages');
  const q = new URLSearchParams({
    client_id: appKey, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256',
    token_access_type: 'offline', redirect_uri: redirectUri(),
  });
  location.href = `https://www.dropbox.com/oauth2/authorize?${q}`;
}

/** Au retour de Dropbox (?code=…), échange le code contre un jeton. */
export async function finishConnect() {
  const params = new URLSearchParams(location.search);
  const code = params.get('code');
  const err = params.get('error');
  if (!code && !err) return false;
  const back = sessionStorage.getItem(`${KEY}/return`) || '#/reglages';
  history.replaceState(null, '', `${location.pathname}${back}`);
  if (err) { status.error = 'Connexion Dropbox annulée.'; notify(); return false; }
  const verifier = sessionStorage.getItem(`${KEY}/verifier`);
  const appKey = syncInfo().appKey;
  const r = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    body: new URLSearchParams({ code, grant_type: 'authorization_code', code_verifier: verifier || '', client_id: appKey, redirect_uri: redirectUri() }),
  });
  if (!r.ok) { status.error = `Connexion Dropbox refusée (${r.status}).`; notify(); return false; }
  const t = await r.json();
  saveCfg({ ...cfg(), appKey, refreshToken: t.refresh_token, accessToken: t.access_token, expiresAt: Date.now() + (t.expires_in - 60) * 1000, base: null, rev: '' });
  sessionStorage.removeItem(`${KEY}/verifier`);
  status.error = '';
  notify();
  return true;
}

export function disconnectDropbox() {
  const { appKey } = cfg();
  saveCfg({ appKey });
  status.error = '';
  notify();
}

async function accessToken() {
  const c = cfg();
  if (c.accessToken && c.expiresAt > Date.now()) return c.accessToken;
  const r = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: c.refreshToken, client_id: c.appKey || DROPBOX_APP_KEY }),
  });
  if (!r.ok) throw new Error(r.status === 400 || r.status === 401 ? 'Accès Dropbox expiré : reconnectez Dropbox.' : `Dropbox indisponible (${r.status})`);
  const t = await r.json();
  saveCfg({ ...cfg(), accessToken: t.access_token, expiresAt: Date.now() + (t.expires_in - 60) * 1000 });
  return t.access_token;
}

async function download(token) {
  const r = await fetch('https://content.dropboxapi.com/2/files/download', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Dropbox-API-Arg': JSON.stringify({ path: FILE }) },
  });
  if (r.status === 409) return { data: null, rev: '' }; // pas encore de fichier
  if (!r.ok) throw new Error(`Lecture Dropbox impossible (${r.status})`);
  let rev = '';
  try { rev = JSON.parse(r.headers.get('Dropbox-API-Result') || '{}').rev || ''; } catch (e) { /* facultatif */ }
  const data = await r.json();
  return { data, rev };
}

async function upload(token, state, rev) {
  const body = JSON.stringify({ app: 'drone-checklist', syncedAt: new Date().toISOString(), state });
  const mode = rev ? { '.tag': 'update', update: rev } : { '.tag': 'overwrite' };
  const r = await fetch('https://content.dropboxapi.com/2/files/upload', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': JSON.stringify({ path: FILE, mode, mute: true }) },
    body,
  });
  if (r.status === 409) return null; // modifié ailleurs entre-temps : on recommence
  if (!r.ok) throw new Error(`Écriture Dropbox impossible (${r.status})`);
  return (await r.json()).rev || '';
}

/** Échange avec Dropbox : télécharge, fusionne, met à jour l'appareil et Dropbox. */
export async function syncNow({ quiet = true } = {}) {
  if (!cfg().refreshToken || status.busy) return null;
  if (!navigator.onLine) return null;
  status.busy = true; status.error = ''; notify();
  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const token = await accessToken();
      const c = cfg();
      const { data, rev } = await download(token);
      const remote = data && data.state ? data.state : null;
      const local = getState();
      const { state: merged, conflicts } = mergeStates(c.base, local, remote);
      if (!sameContent(merged, local)) replaceState(merged);
      let newRev = rev;
      if (!remote || !sameContent(merged, remote)) {
        newRev = await upload(token, merged, rev);
        if (newRev === null) continue;
      }
      saveCfg({ ...cfg(), base: merged, rev: newRev, lastSyncAt: new Date().toISOString() });
      return { conflicts, changed: !sameContent(merged, local) };
    }
    throw new Error('Dropbox occupé, réessayez.');
  } catch (e) {
    status.error = e.message || String(e);
    if (!quiet) throw e;
    return null;
  } finally {
    status.busy = false;
    notify();
  }
}

/** Synchronise à l'ouverture, au retour sur l'app, en ligne, et quelques secondes après chaque modification. */
export function startAutoSync() {
  let timer = null;
  onLocalChange(() => {
    clearTimeout(timer);
    timer = setTimeout(() => syncNow(), 4000);
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
  window.addEventListener('online', () => syncNow());
  finishConnect().catch((e) => { status.error = e.message; notify(); }).finally(() => syncNow());
}
