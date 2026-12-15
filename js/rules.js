// Logique métier pure (sans DOM), testée par tests/rules.test.mjs.
import { CHECKLISTS } from './checklists.js';

export const DAY = 24 * 60 * 60 * 1000;

/** La classe C0 est-elle perdue pour cette sortie ? (Mini 5 Pro + batterie Plus) */
export function classLost(drone, outing) {
  return Boolean(drone && drone.plusLosesClass && outing && outing.battery === 'plus');
}

/** Sous-catégorie effective : A3 si la classe est perdue, sinon celle de la sortie. */
export function effectiveSubcat(drone, outing) {
  if (classLost(drone, outing)) return 'A3';
  return (outing && outing.subcategory) || 'A1';
}

/** Un item s'applique-t-il dans ce contexte ? */
export function applies(item, drone, outing) {
  const w = item.when;
  if (!w) return true;
  const mass = Number(drone && drone.massG) || 0;
  if (w.minMassG != null && !(mass >= w.minMassG)) return false;
  if (w.maxMassG != null && !(mass <= w.maxMassG)) return false;
  if (w.battery && (!outing || outing.battery !== w.battery)) return false;
  if (w.classLost != null && classLost(drone, outing) !== w.classLost) return false;
  if (w.subcats && !w.subcats.includes(effectiveSubcat(drone, outing))) return false;
  return true;
}

/** Sections visibles d'une phase, items personnels inclus. */
export function sectionsFor(phase, drone, outing, customItems = []) {
  const base = CHECKLISTS[phase] || [];
  const sections = base.map((s) => ({
    ...s,
    items: s.items.filter((it) => applies(it, drone, outing)),
  }));
  const mine = customItems.filter((c) => c.phase === phase);
  if (mine.length) {
    sections.push({
      id: 'custom',
      title: 'Mes items',
      items: mine.map((c) => ({ id: c.id, label: c.label, blocking: Boolean(c.blocking), custom: true })),
    });
  }
  return sections.filter((s) => s.items.length || s.weather);
}

/** Un item est réglé s'il est coché ou justifié (non applicable avec motif). */
export function isDone(outing, itemId) {
  const c = outing && outing.checks && outing.checks[itemId];
  return Boolean(c && (c.checked || (c.na && c.reason)));
}

/** Progression d'une phase. */
export function phaseProgress(phase, drone, outing, customItems = []) {
  const items = sectionsFor(phase, drone, outing, customItems).flatMap((s) => s.items);
  const done = items.filter((it) => isDone(outing, it.id)).length;
  const blocking = items.filter((it) => it.blocking && !isDone(outing, it.id));
  const extra = phase === 'site' && !outing.battery ? 1 : 0; // question batterie obligatoire
  return { total: items.length, done, blocking, blockingCount: blocking.length + extra };
}

/** Rappels d'échéance à afficher sur l'accueil. */
export function reminders(state, now = Date.now()) {
  const out = [];
  const p = state.pilot || {};
  const s = state.settings || {};
  const days = (iso) => Math.ceil((new Date(iso).getTime() - now) / DAY);
  const since = (iso) => Math.floor((now - new Date(iso).getTime()) / DAY);

  if (!p.operatorNumber) {
    out.push({ level: 'warn', text: 'Numéro d’exploitant AlphaTango à renseigner dans le profil', href: '#/reglages' });
  }
  if (p.insuranceExpiry) {
    const d = days(p.insuranceExpiry);
    if (d < 0) out.push({ level: 'danger', text: 'Assurance responsabilité civile expirée', href: '#/reglages' });
    else if (d <= 60) out.push({ level: 'warn', text: `Assurance responsabilité civile : échéance dans ${d} jour${d > 1 ? 's' : ''}`, href: '#/reglages' });
  } else {
    out.push({ level: 'warn', text: 'Échéance de l’assurance à renseigner', href: '#/reglages' });
  }
  if (p.trainingDate) {
    // L'attestation A1/A3 est valable 5 ans.
    const exp = new Date(p.trainingDate);
    exp.setFullYear(exp.getFullYear() + 5);
    const d = days(exp.toISOString());
    if (d < 0) out.push({ level: 'warn', text: 'Attestation A1/A3 expirée', href: '#/reglages' });
    else if (d <= 90) out.push({ level: 'info', text: `Attestation A1/A3 : expire dans ${d} jours`, href: '#/reglages' });
  }
  for (const d of state.drones || []) {
    if (!d.firmwareCheckedAt) {
      out.push({ level: 'info', text: `${d.model} : date de vérification du firmware inconnue`, href: '#/flotte' });
    } else {
      const n = since(d.firmwareCheckedAt);
      if (n > 30) out.push({ level: 'info', text: `Firmware : dernière vérification il y a ${n} jours`, href: '#/flotte' });
    }
  }
  const limit = Number(s.batteryCycleWarn) || 200;
  for (const b of state.batteries || []) {
    if (!b.retired && b.cycles >= limit) {
      out.push({ level: 'info', text: `Batterie ${b.label} : ${b.cycles} cycles, à surveiller`, href: '#/flotte' });
    }
  }
  if (!state.lastBackupAt) {
    out.push({ level: 'info', text: 'Aucune sauvegarde vers Dropbox pour l’instant', href: '#/reglages' });
  } else if (since(state.lastBackupAt) > 14) {
    out.push({ level: 'info', text: `Dernière sauvegarde il y a ${since(state.lastBackupAt)} jours`, href: '#/reglages' });
  }
  return out;
}

/** Durée d'un vol en ms (en cours : jusqu'à `now`). */
export function flightDuration(f, now = Date.now()) {
  if (!f || !f.takeoff) return 0;
  const end = f.landing ? new Date(f.landing).getTime() : now;
  return Math.max(0, end - new Date(f.takeoff).getTime());
}

/** Bilan d'une sortie. */
export function outingSummary(outing, now = Date.now()) {
  const flights = outing.flights || [];
  const totalMs = flights.reduce((a, f) => a + flightDuration(f, now), 0);
  const events = flights.flatMap((f) => f.events || []);
  const alerts = events.filter((e) => ['wind', 'person', 'signal', 'rth'].includes(e.type));
  const shots = outing.shots || [];
  const batteryUse = {};
  for (const f of flights) if (f.batteryId) batteryUse[f.batteryId] = (batteryUse[f.batteryId] || 0) + 1;
  return {
    flights: flights.length,
    totalMs,
    alerts: alerts.length,
    incidents: events.filter((e) => e.type === 'incident').length,
    shotsDone: shots.filter((s) => s.done).length,
    shotsTotal: shots.length,
    batteryUse,
  };
}

/** Cycles ajoutés à la clôture : un cycle par vol effectué avec chaque batterie. */
export function applyBatteryCycles(batteries, batteryUse) {
  return batteries.map((b) => (batteryUse[b.id] ? { ...b, cycles: (Number(b.cycles) || 0) + batteryUse[b.id] } : b));
}

/** Formate une durée en mm:ss ou h:mm:ss. */
export function fmtDuration(ms) {
  const t = Math.floor(ms / 1000);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** Durée lisible : « 51 min », « 1 h 05 ». */
export function fmtMinutes(ms) {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

/** Vérifie et normalise un fichier de sauvegarde importé. */
export function validateBackup(data) {
  if (!data || typeof data !== 'object') throw new Error('Fichier illisible.');
  if (data.app !== 'drone-checklist') throw new Error('Ce fichier n’est pas une sauvegarde Drone Checklist.');
  if (!data.state || typeof data.state !== 'object') throw new Error('Sauvegarde vide.');
  const st = data.state;
  for (const k of ['drones', 'batteries', 'outings']) {
    if (st[k] != null && !Array.isArray(st[k])) throw new Error(`Sauvegarde abîmée (${k}).`);
  }
  return st;
}
