// Stockage local (sur l'appareil) et sauvegarde par fichier.
import { validateBackup } from './rules.js';

const KEY = 'drone-checklist/v1';
export const SCHEMA_VERSION = 1;

export function uid() {
  return Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
}

export function defaultState() {
  return {
    schema: SCHEMA_VERSION,
    pilot: {
      name: 'yann',
      operatorNumber: '',
      trainingDate: '',
      insuranceCompany: '',
      insuranceExpiry: '',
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
    if (raw) return { ...defaultState(), ...JSON.parse(raw) };
  } catch (e) {
    console.warn('Lecture des données impossible', e);
  }
  return defaultState();
}

export function getState() {
  return state;
}

/** Applique une modification et enregistre. `fn` reçoit l'état et peut le muter. */
export function update(fn) {
  fn(state);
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
  const name = backupFileName();
  const blob = new Blob([makeBackup()], { type: 'application/json' });
  const file = typeof File !== 'undefined' ? new File([blob], name, { type: 'application/json' }) : null;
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
  update((s) => { s.lastBackupAt = new Date().toISOString(); });
  return true;
}

/** Remplace toutes les données par celles d'un fichier de sauvegarde. */
export async function importBackup(file) {
  const text = await file.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error('Fichier illisible (JSON invalide).');
  }
  const st = validateBackup(data);
  state = { ...defaultState(), ...st };
  persist();
  listeners.forEach((l) => l(state));
  return state;
}

export function resetAll() {
  state = defaultState();
  persist();
  listeners.forEach((l) => l(state));
}
