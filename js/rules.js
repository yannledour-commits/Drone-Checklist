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
  if (w.transport && !w.transport.includes((outing && outing.transport) || 'voiture')) return false;
  const wx = (outing && outing.weather) || {};
  if (w.cold && !(wx.temp !== '' && wx.temp != null && Number(wx.temp) < 8)) return false;
  if (w.wet && !(Number(wx.rainProb) >= 40 || Number(wx.rain) > 0)) return false;
  return true;
}

/** Sections visibles d'une phase, items personnels inclus. */
export function sectionsFor(phase, drone, outing, customItems = []) {
  const base = CHECKLISTS[phase] || [];
  const sections = base.map((s) => ({
    ...s,
    items: s.items.filter((it) => applies(it, drone, outing)),
  }));
  const toItem = (c) => ({ id: c.id, label: c.label, blocking: Boolean(c.blocking), custom: true, ...(c.group ? { group: c.group } : {}) });
  const mine = [];
  for (const c of customItems.filter((x) => x.phase === phase)) {
    const sec = c.section && sections.find((s) => s.id === c.section);
    if (sec) {
      // Rangé après le dernier item de la même famille, sinon en fin d'étape.
      const item = toItem(c);
      if (!item.group && sec.items.some((it) => it.group)) item.group = 'Mes items';
      let at = -1;
      sec.items.forEach((it, k) => { if (it.group === item.group) at = k; });
      if (at >= 0) sec.items.splice(at + 1, 0, item); else sec.items.push(item);
    } else mine.push(c);
  }
  if (mine.length) {
    sections.push({
      id: 'custom',
      title: 'Mes items',
      items: mine.map(toItem),
    });
  }
  return sections.filter((s) => s.items.length || s.panel);
}

/** Un item est réglé s'il est coché ou marqué non applicable (motif exigé seulement pour les points bloquants). */
export function isDone(outing, itemId) {
  const c = outing && outing.checks && outing.checks[itemId];
  return Boolean(c && (c.checked || c.na));
}

/** Progression d'une phase. */
export function phaseProgress(phase, drone, outing, customItems = []) {
  const items = sectionsFor(phase, drone, outing, customItems).flatMap((s) => s.items);
  const done = items.filter((it) => isDone(outing, it.id)).length;
  const blocking = items.filter((it) => it.blocking && !isDone(outing, it.id));
  const extra = phase === 'site' && !outing.battery ? 1 : 0; // question batterie obligatoire
  return { total: items.length, done, blocking, blockingCount: blocking.length + extra };
}

/** Ajoute des années à une date AAAA-MM-JJ (validité de 5 ans, etc.). */
export function addYears(isoDay, years) {
  const [y, m, d] = String(isoDay).slice(0, 10).split('-').map(Number);
  if (!y) return '';
  const dt = new Date(Date.UTC(y + years, m - 1, d));
  return dt.toISOString().slice(0, 10);
}

/** Nombre de jours entiers entre aujourd'hui et une date AAAA-MM-JJ (négatif si passée). */
export function daysUntil(isoDay, now = Date.now()) {
  const [y, m, d] = String(isoDay).slice(0, 10).split('-').map(Number);
  const t = new Date(now);
  const today = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate());
  return Math.round((Date.UTC(y, m - 1, d) - today) / DAY);
}

/**
 * Échéancier des validités : exploitant, attestation, assurance, échéances personnelles.
 * Statut : ok, soon (dans le délai d'alerte), expired, missing (à renseigner).
 */
export function deadlines(state, now = Date.now()) {
  const p = state.pilot || {};
  const list = [
    { id: 'operator', label: 'Enregistrement exploitant AlphaTango', date: p.operatorExpiry, warnDays: 90, required: true,
      detail: p.operatorNumber ? `N° ${p.operatorNumber}` : 'Numéro à renseigner' },
    { id: 'training', label: 'Attestation de formation A1/A3', date: p.trainingExpiry || (p.trainingDate ? addYears(p.trainingDate, 5) : ''), warnDays: 90, required: false,
      detail: p.pilotId ? `Télépilote ${p.pilotId}` : 'Conseillée en C0, obligatoire avec la batterie Plus' },
    { id: 'insurance', label: 'Assurance responsabilité civile', date: p.insuranceExpiry, warnDays: 45, required: true,
      detail: p.insuranceCompany || '' },
    ...(p.customDeadlines || []).map((c) => ({ id: c.id, label: c.label, date: c.date, warnDays: Number(c.warnDays) || 30, required: false, detail: '', custom: true })),
  ];
  return list
    .map((d) => {
      if (!d.date) return { ...d, daysLeft: null, status: 'missing' };
      const n = daysUntil(d.date, now);
      return { ...d, daysLeft: n, status: n < 0 ? 'expired' : n <= d.warnDays ? 'soon' : 'ok' };
    })
    .sort((a, b) => (a.daysLeft ?? -1e9) - (b.daysLeft ?? -1e9));
}

/** Texte court d'une échéance : « dans 23 jours », « expirée depuis 3 jours ». */
export function deadlineText(d) {
  if (d.status === 'missing') return 'date à renseigner';
  const n = Math.abs(d.daysLeft);
  const j = `${n}\u00a0jour${n > 1 ? 's' : ''}`;
  if (d.daysLeft < 0) return `expirée depuis ${j}`;
  if (d.daysLeft === 0) return 'expire aujourd\u2019hui';
  if (n >= 730) return `dans ${Math.floor(n / 365)}\u00a0ans`;
  if (n >= 365) return 'dans plus d\u2019un an';
  return `dans ${j}`;
}

/** Rappels à afficher sur l'accueil. */
export function reminders(state, now = Date.now(), syncedAt = '') {
  const out = [];
  const s = state.settings || {};
  const since = (iso) => Math.floor((now - new Date(iso).getTime()) / DAY);

  if (!(state.pilot || {}).operatorNumber) {
    out.push({ level: 'warn', text: 'Num\u00e9ro d\u2019exploitant AlphaTango \u00e0 renseigner dans le profil', href: '#/reglages' });
  }
  for (const d of deadlines(state, now)) {
    if (d.status === 'expired') out.push({ level: 'danger', text: `${d.label}\u00a0: ${deadlineText(d)}`, href: '#/echeances' });
    else if (d.status === 'soon') out.push({ level: 'warn', text: `${d.label}\u00a0: \u00e9ch\u00e9ance ${deadlineText(d)}`, href: '#/echeances' });
    else if (d.status === 'missing' && d.required) out.push({ level: 'warn', text: `${d.label}\u00a0: date de fin de validit\u00e9 \u00e0 renseigner`, href: '#/echeances' });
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
  if (syncedAt && since(syncedAt) <= 14) {
    // Synchronisé avec Dropbox récemment : c'est une sauvegarde.
  } else if (!state.lastBackupAt) {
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
  const logs = outing.logs || [];
  // Les vols importés d'AirData comptent quand aucun vol n'a été chronométré dans l'app.
  const useLogs = !flights.length && logs.length > 0;
  const totalMs = useLogs ? logs.reduce((a, l) => a + (l.durationMs || 0), 0) : flights.reduce((a, f) => a + flightDuration(f, now), 0);
  const events = flights.flatMap((f) => f.events || []);
  const alerts = events.filter((e) => ['wind', 'person', 'signal', 'rth'].includes(e.type));
  const shots = outing.shots || [];
  const batteryUse = {};
  for (const f of flights) if (f.batteryId) batteryUse[f.batteryId] = (batteryUse[f.batteryId] || 0) + 1;
  return {
    flights: useLogs ? logs.length : flights.length,
    totalMs,
    logs: logs.length,
    maxHeightM: logs.reduce((m, l) => Math.max(m, l.maxHeightM || 0), 0),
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

/** Met à jour d'anciennes données (version 1.0) vers le format courant. */
export function migrate(state) {
  const p = state.pilot || (state.pilot = {});
  if (p.trainingDate && !p.trainingExpiry) p.trainingExpiry = addYears(p.trainingDate, 5);
  if (!Array.isArray(p.customDeadlines)) p.customDeadlines = [];
  return state;
}

/** Champs du profil qu'un fichier « profil » peut remplir. */
export const PROFILE_FIELDS = ['name', 'operatorNumber', 'operatorRegisteredAt', 'operatorExpiry', 'pilotId', 'trainingExpiry',
  'insuranceCompany', 'insuranceExpiry', 'docsFolder'];

/** Fusionne un fichier « profil » dans le profil existant, sans toucher au reste. */
export function mergeProfile(pilot, incoming) {
  const out = { ...pilot };
  for (const k of PROFILE_FIELDS) if (incoming[k]) out[k] = String(incoming[k]);
  if (Array.isArray(incoming.customDeadlines)) {
    const ids = new Set((out.customDeadlines || []).map((c) => c.id));
    out.customDeadlines = [...(out.customDeadlines || []), ...incoming.customDeadlines.filter((c) => c && c.id && !ids.has(c.id))];
  }
  return out;
}

/**
 * Vérifie un fichier importé. Deux sortes :
 * - sauvegarde complète : { app, state } → { state }
 * - profil seul : { app, kind: 'profil', pilot } → { profile } (fusionné, rien d'autre n'est remplacé)
 */
export function validateBackup(data) {
  if (!data || typeof data !== 'object') throw new Error('Fichier illisible.');
  if (data.app !== 'drone-checklist') throw new Error('Ce fichier n’est pas une sauvegarde Drone Checklist.');
  if (data.kind === 'profil') {
    if (!data.pilot || typeof data.pilot !== 'object') throw new Error('Fichier de profil vide.');
    return { profile: data.pilot };
  }
  if (!data.state || typeof data.state !== 'object') throw new Error('Sauvegarde vide.');
  const st = data.state;
  for (const k of ['drones', 'batteries', 'outings']) {
    if (st[k] != null && !Array.isArray(st[k])) throw new Error(`Sauvegarde abîmée (${k}).`);
  }
  return { state: st };
}

/**
 * Fichier calendrier (.ics) des échéances, avec des alarmes avant chaque date.
 * À ouvrir sur l'iPhone ou le PC pour recevoir les alertes du calendrier,
 * même quand l'app est fermée.
 */
export function makeIcs(items, now = new Date()) {
  const esc = (t) => String(t).replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\n/g, '\\n');
  const ymd = (iso) => iso.slice(0, 10).replace(/-/g, '');
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Drone Checklist//FR', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Drone Checklist'];
  for (const d of items) {
    if (!d.date) continue;
    const end = new Date(`${d.date.slice(0, 10)}T12:00:00Z`);
    end.setUTCDate(end.getUTCDate() + 1);
    const offsets = [...new Set([d.warnDays, 30, 7].filter((n) => n && n <= d.warnDays))].sort((a, b) => b - a);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${d.id}-${ymd(d.date)}@drone-checklist`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${ymd(d.date)}`,
      `DTEND;VALUE=DATE:${ymd(end.toISOString())}`,
      `SUMMARY:${esc(`Drone : échéance ${d.label}`)}`,
      `DESCRIPTION:${esc(`Échéance ce jour : ${d.label}.${d.detail ? ` ${d.detail}.` : ''} Pensez au renouvellement.`)}`,
      'TRANSP:TRANSPARENT',
    );
    for (const n of offsets) {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(`${d.label} : échéance dans ${n} jours`)}`, `TRIGGER:-P${n - 1}DT15H`, 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  // Lignes repliées à 70 caractères (norme iCalendar).
  const fold = (l) => (l.length <= 70 ? l : l.match(/.{1,70}/gu).join('\r\n '));
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** Emplacements possibles d'un item personnel : étape et famille, pour chaque phase. */
export function customSlots() {
  const out = [];
  for (const phase of ['prep', 'site', 'closing']) {
    for (const s of CHECKLISTS[phase] || []) {
      if (!s.items || !s.items.length) continue;
      const groups = [...new Set(s.items.map((it) => it.group).filter(Boolean))];
      if (groups.length) for (const g of groups) out.push({ phase, section: s.id, group: g, title: s.title });
      else out.push({ phase, section: s.id, group: '', title: s.title });
    }
  }
  return out;
}

/**
 * Associe une batterie à un vol importé d'AirData (le CSV ne dit pas laquelle).
 * Le cycle est compté seulement si la sortie n'a pas de journal de vol dans l'app,
 * sinon il l'est déjà à la clôture. Changer de batterie déplace le cycle.
 */
export function setLogBattery(batteries, outing, logId, batteryId) {
  const log = (outing.logs || []).find((l) => l.id === logId);
  if (!log) return batteries;
  let bats = batteries;
  if (log.cycleOn) bats = bats.map((b) => (b.id === log.cycleOn ? { ...b, cycles: Math.max(0, (Number(b.cycles) || 0) - 1) } : b));
  log.cycleOn = '';
  log.batteryId = batteryId || '';
  if (batteryId && !(outing.flights || []).length && bats.some((b) => b.id === batteryId)) {
    bats = bats.map((b) => (b.id === batteryId ? { ...b, cycles: (Number(b.cycles) || 0) + 1 } : b));
    log.cycleOn = batteryId;
  }
  return bats;
}
