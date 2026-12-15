// Import des journaux de vol exportés par AirData (fichier CSV d'un vol,
// lien « CSV » sous la carte du vol sur app.airdata.com).
// Fonctions pures, testées : aucune donnée ne quitte l'appareil.

/** Découpe un CSV (virgule ou point-virgule, champs entre guillemets possibles). */
export function parseCsv(text) {
  const src = String(text || '').replace(/^﻿/, '');
  const firstLine = src.slice(0, src.indexOf('\n') >>> 0);
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [];
  let field = '';
  let q = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (q) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i += 1; } else q = false;
      } else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// Conversion vers le système métrique selon l'unité indiquée dans l'en-tête.
// Tolérant aux variantes d'écriture (feet, ft, pieds, meters, m, mètres, mph, m/s, km/h…).
const lengthFactor = (u) => (/^(f|ft|pied)/.test(u) ? 0.3048 : 1);
function speedFactor(u) {
  if (/mph|mile|milles/.test(u)) return 1.609344;
  if (/km|kph|kmh/.test(u)) return 1;
  if (/m\/s|mps|second|seconde/.test(u)) return 3.6;
  return 1;
}

function column(headers, name) {
  const i = headers.findIndex((h) => h === name || h.startsWith(`${name}(`));
  if (i < 0) return null;
  const unit = (headers[i].match(/\(([^)]+)\)/) || [])[1] || '';
  return { i, unit: unit.toLowerCase() };
}

const num = (v) => {
  const n = Number(String(v ?? '').trim().replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/** Résumé d'un vol à partir du CSV AirData (hauteurs en m, vitesses en km/h). */
export function parseAirdata(text, fileName = '') {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('Fichier vide ou illisible');
  const headers = rows[0].map((h) => h.trim());
  const col = {
    t: column(headers, 'time'),
    dt: column(headers, 'datetime'),
    lat: column(headers, 'latitude'),
    lon: column(headers, 'longitude'),
    h: column(headers, 'height_above_takeoff'),
    speed: column(headers, 'speed'),
    dist: column(headers, 'distance'),
    bat: column(headers, 'battery_percent'),
    temp: column(headers, 'battery_temperature'),
    photo: column(headers, 'isPhoto'),
    video: column(headers, 'isVideo'),
    msg: column(headers, 'message'),
  };
  if (!col.t || !col.lat || !col.lon || !col.h) throw new Error('Ce fichier ne ressemble pas à un export CSV AirData');
  const lenK = (c) => (c ? lengthFactor(c.unit) : 1);
  const spdK = (c) => (c ? speedFactor(c.unit) : 1);
  const get = (r, c) => (c ? num(r[c.i]) : null);

  const data = rows.slice(1).filter((r) => r.length >= headers.length - 2);
  let first = null;
  let last = null;
  let maxH = 0;
  let maxDist = 0;
  let maxSpeed = 0;
  let batStart = null;
  let batEnd = null;
  let maxTemp = null;
  let photos = 0;
  let wasPhoto = false;
  let videoMs = 0;
  let prevT = null;
  let prevVideo = false;
  let takeoff = null;
  const track = [];
  const messages = new Set();
  for (const r of data) {
    const t = get(r, col.t);
    if (t == null) continue;
    const h = (get(r, col.h) ?? 0) * lenK(col.h);
    const sp = (get(r, col.speed) ?? 0) * spdK(col.speed);
    const lat = get(r, col.lat);
    const lon = get(r, col.lon);
    const okPos = lat != null && lon != null && !(lat === 0 && lon === 0);
    if (okPos && !takeoff) takeoff = { lat, lon };
    const flying = h > 0.5 || sp > 1;
    if (flying) { if (first == null) first = t; last = t; }
    maxH = Math.max(maxH, h);
    maxSpeed = Math.max(maxSpeed, sp);
    if (col.dist) maxDist = Math.max(maxDist, (get(r, col.dist) ?? 0) * lenK(col.dist));
    const b = get(r, col.bat);
    if (b != null && b > 0) { if (batStart == null) batStart = b; batEnd = b; }
    let tp = get(r, col.temp);
    if (tp != null && col.temp.unit.startsWith('f')) tp = Math.round(((tp - 32) / 1.8) * 10) / 10;
    if (tp != null) maxTemp = maxTemp == null ? tp : Math.max(maxTemp, tp);
    const isP = get(r, col.photo) === 1;
    if (isP && !wasPhoto) photos += 1;
    wasPhoto = isP;
    const isV = get(r, col.video) === 1;
    if (isV && prevVideo && prevT != null) videoMs += t - prevT;
    prevVideo = isV;
    prevT = t;
    if (okPos) track.push([lat, lon]);
    if (col.msg && r[col.msg.i] && r[col.msg.i].trim()) messages.add(r[col.msg.i].trim());
  }
  if (!takeoff) throw new Error('Aucune position GPS dans ce fichier');

  const firstRow = data[0];
  const startRaw = col.dt ? String(firstRow[col.dt.i] || '').trim() : '';
  const start = startRaw ? new Date(`${startRaw.replace(' ', 'T')}${/Z|[+-]\d\d:?\d\d$/.test(startRaw) ? '' : 'Z'}`) : null;
  const t0 = get(firstRow, col.t) || 0;
  const durationMs = first != null ? last - first : (prevT ?? 0) - t0;
  const takeoffAt = start && !Number.isNaN(start.getTime()) ? new Date(start.getTime() + ((first ?? t0) - t0)) : null;

  // Trace allégée (150 points au plus) pour l'afficher sans alourdir les données.
  const step = Math.max(1, Math.ceil(track.length / 150));
  const light = track.filter((_, k) => k % step === 0).map(([a, b]) => [Math.round(a * 1e6) / 1e6, Math.round(b * 1e6) / 1e6]);

  // Réglages lus dans les messages DJI : hauteur max et altitude de retour auto.
  const all = [...messages].join(' ');
  const mHeight = all.match(/Maximum Flight Altitude to (\d+)\s*m/i);
  const mRth = all.match(/Return-To-Home altitude to (\d+)\s*m/i);

  return {
    source: 'AirData',
    heightLimitSetM: mHeight ? Number(mHeight[1]) : null,
    rthHeightM: mRth ? Number(mRth[1]) : null,
    file: fileName,
    takeoffAt: takeoffAt ? takeoffAt.toISOString() : '',
    durationMs: Math.max(0, Math.round(durationMs)),
    maxHeightM: Math.round(maxH * 10) / 10,
    maxDistanceM: Math.round(maxDist),
    maxSpeedKmh: Math.round(maxSpeed * 10) / 10,
    batteryStart: batStart,
    batteryEnd: batEnd,
    maxBatteryTempC: maxTemp,
    photos,
    videoMs: Math.round(videoMs),
    takeoff,
    track: light,
    messages: [...messages].filter((m) => !/^Flying over|^En vol$/i.test(m)).slice(0, 12),
  };
}

/** Date locale (AAAA-MM-JJ) d'un instant ISO. */
export function localDay(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Choisit la sortie à laquelle rattacher un vol : même jour, et la plus proche
 * du point de décollage si plusieurs (à moins de 5 km). Renvoie null sinon.
 */
export function matchOuting(log, outings, distance) {
  if (!log.takeoffAt) return null;
  const day = localDay(log.takeoffAt);
  const same = outings.filter((o) => o.date === day);
  if (!same.length) return null;
  const withLoc = same.filter((o) => o.location).map((o) => ({ o, d: distance(o.location, log.takeoff) })).sort((a, b) => a.d - b.d);
  if (withLoc.length && withLoc[0].d <= 5000) return withLoc[0].o;
  const noLoc = same.filter((o) => !o.location);
  return noLoc[0] || (same.length === 1 ? same[0] : null);
}

/** Même vol déjà importé ? (même heure de décollage à 5 s près et même durée à 5 s près) */
export function sameLog(a, b) {
  return Math.abs(new Date(a.takeoffAt) - new Date(b.takeoffAt)) < 5000 && Math.abs(a.durationMs - b.durationMs) < 5000;
}
