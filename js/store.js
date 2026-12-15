// Stockage local (sur l'appareil) et sauvegarde par fichier.
import { mergeProfile, migrate, validateBackup } from './rules.js';

const KEY = 'drone-checklist/v1';
export const SCHEMA_VERSION = 1;

export function uid() {
  return Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
}

export function defaultState() {
  return {
    schema: SCHEMA_VERSION,
    pilot: {
      name: '',
      operatorNumber: '',
      operatorRegisteredAt: '',
      operatorExpiry: '',
      pilotId: '',
      trainingExpiry: '',
      insuranceCompany: '',
      insuranceExpiry: '',
      customDeadlines: [],
      docsFolder: 'Dropbox / Drone / Doc officielle',
    },
    drones: [
      {
        id: 'd1',
        model: 'DJI Mini 5 Pro',
        droneClass: 'C0',
        massG: 249,
        plusLosesClass: true,
        firmware: '',
        firmwareCheckedAt: '',
        notes: 'Classe C0 avec la batterie standard uniquement.',
      },
    ],
    batteries: [
      { id: 'b1', label: 'B1', type: 'standard', cycles: 0, droneId: 'd1' },
      { id: 'b2', label: 'B2', type: 'standard', cycles: 0, droneId: 'd1' },
      { id: 'b3', label: 'B3', type: 'standard', cycles: 0, droneId: 'd1' },
    ],
    outings: [],
    customItems: [],
    settings: { batteryAlertMin: 20, batteryCycleWarn: 200 },
    lastBackupAt: '',
  };
}

let state = load();
const listeners = new Set();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return migrate({ ...defaultState(), ...JSON.parse(raw) });
  } catch (e) {
    console.warn('Lecture des données impossible', e);
  }
  return defaultState();
}

export function getState() {
  return state;
}

const changeHooks = new Set();
/** Prévenu à chaque modification faite par l'utilisateur (pour la synchronisation). */
export function onLocalChange(fn) {
  changeHooks.add(fn);
}

/** Applique une modification et enregistre. `fn` reçoit l'état et peut le muter. */
export function update(fn) {
  fn(state);
  state.modifiedAt = new Date().toISOString();
  persist();
  listeners.forEach((l) => l(state));
  changeHooks.forEach((h) => h());
}

/** Modification enregistrée sans réafficher (saisie dans un champ). */
export function touch() {
  state.modifiedAt = new Date().toISOString();
  persist();
  changeHooks.forEach((h) => h());
}

/** Remplace l'état par celui venu de la synchronisation (sans la redéclencher). */
export function replaceState(next) {
  state = migrate({ ...defaultState(), ...next });
  persist();
  listeners.forEach((l) => l(state));
}

export function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (e) {
    console.error('Enregistrement impossible', e);
  }
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Demande au navigateur de ne pas purger les données (iOS notamment). */
export async function requestPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch (e) { /* sans effet si refusé */ }
  return false;
}

export function backupFileName(date = new Date()) {
  const d = date.toISOString().slice(0, 10);
  return `drone-checklist-sauvegarde-${d}.json`;
}

export function makeBackup() {
  return JSON.stringify({ app: 'drone-checklist', schema: SCHEMA_VERSION, exportedAt: new Date().toISOString(), state }, null, 2);
}

/**
 * Exporte la sauvegarde. Sur iPhone et iPad, la feuille de partage permet
 * « Enregistrer dans Fichiers » puis le dossier Dropbox ; sur PC, le fichier
 * est téléchargé et peut être déplacé dans le dossier Dropbox.
 */
export async function exportBackup() {
  const ok = await saveFile(backupFileName(), makeBackup(), 'application/json');
  if (ok) update((s) => { s.lastBackupAt = new Date().toISOString(); });
  return ok;
}

/**
 * Enregistre un fichier : feuille de partage sur iPhone et iPad,
 * téléchargement classique sur PC. Renvoie false si l'utilisateur annule.
 */
export async function saveFile(name, content, type) {
  const blob = new Blob([content], { type });
  const file = typeof File !== 'undefined' ? new File([blob], name, { type }) : null;
  let shared = false;
  const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  if (touch && file && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      shared = true;
    } catch (e) {
      if (e && e.name === 'AbortError') return false;
    }
  }
  if (!shared) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  return true;
}

/**
 * Importe un fichier : une sauvegarde complète remplace toutes les données,
 * un fichier « profil » met seulement à jour le profil pilote.
 * Renvoie 'state' ou 'profile' selon le cas.
 */
export async function importBackup(file) {
  const text = await file.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error('Fichier illisible (JSON invalide).');
  }
  const res = validateBackup(data);
  if (res.profile) {
    state.pilot = mergeProfile(state.pilot, res.profile);
  } else {
    state = migrate({ ...defaultState(), ...res.state });
  }
  persist();
  listeners.forEach((l) => l(state));
  return res.profile ? 'profile' : 'state';
}

export function resetAll() {
  state = defaultState();
  persist();
  listeners.forEach((l) => l(state));
}
