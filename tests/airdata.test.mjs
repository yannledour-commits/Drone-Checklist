// Import des journaux AirData : npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchOuting, parseAirdata, parseCsv, sameLog } from '../js/airdata.js';
import { distanceM } from '../js/geo.js';
import { outingSummary } from '../js/rules.js';

const csv = readFileSync(new URL('./fixtures/airdata-exemple.csv', import.meta.url), 'utf8');

test('CSV : guillemets, point-virgule et BOM', () => {
  assert.deepEqual(parseCsv('﻿a,b\n1,"x, ""y"""\n'), [['a', 'b'], ['1', 'x, "y"']]);
  assert.deepEqual(parseCsv('a;b\r\n1;2\r\n'), [['a', 'b'], ['1', '2']]);
});

test('vol AirData : durée, hauteur en mètres, batterie, photos, vidéo, trace', () => {
  const l = parseAirdata(csv, 'vol.csv');
  assert.equal(l.durationMs, 119900); // de la mise en vol à l'atterrissage
  assert.equal(l.takeoffAt, '2026-12-15T13:10:05.000Z');
  assert.equal(l.maxHeightM, 25.9); // 85 pieds
  assert.equal(l.maxSpeedKmh, 19.3); // 12 mph
  assert.equal(l.batteryStart, 95);
  assert.equal(l.batteryEnd, 78);
  assert.equal(l.maxBatteryTempC, 20);
  assert.equal(l.photos, 2);
  assert.ok(l.videoMs > 49000 && l.videoMs < 50100);
  assert.deepEqual(l.takeoff, { lat: 44.41937, lon: 4.41135 });
  assert.ok(l.track.length <= 151 && l.track.length > 50);
  assert.ok(l.maxDistanceM > 150 && l.maxDistanceM < 200);
  assert.deepEqual(l.messages, ['Strong wind. Fly with caution.']);
});

test('vol AirData en unités métriques', () => {
  const m = 'time(millisecond),datetime(utc),latitude,longitude,height_above_takeoff(meters),speed(m/s),battery_percent\n0,2026-12-15 10:00:00,44.4,4.4,0,0,90\n1000,2026-12-15 10:00:01,44.4,4.4,30,5,89\n2000,2026-12-15 10:00:02,44.4,4.4,0,0,88\n';
  const l = parseAirdata(m);
  assert.equal(l.maxHeightM, 30);
  assert.equal(l.maxSpeedKmh, 18);
  assert.equal(l.durationMs, 0);
});

test('vol AirData : variantes d’unités (mètres par seconde, pieds)', () => {
  const m = 'time(millisecond),datetime(utc),latitude,longitude,height_above_takeoff(m),speed(meters/second)\n0,2026-12-15 10:00:00,44.4,4.4,0,0\n1000,2026-12-15 10:00:01,44.4,4.4,40,10\n';
  const l = parseAirdata(m);
  assert.equal(l.maxHeightM, 40);
  assert.equal(l.maxSpeedKmh, 36);
  const f = 'time(millisecond),latitude,longitude,height_above_takeoff(ft),speed(km/h)\n0,44.4,4.4,100,20\n';
  assert.equal(parseAirdata(f).maxHeightM, 30.5);
  assert.equal(parseAirdata(f).maxSpeedKmh, 20);
});

test('réglages DJI Fly lus dans les messages (cas d’un vrai vol)', () => {
  const m = 'time(millisecond),datetime(utc),latitude,longitude,height_above_takeoff(feet),speed(mph),message\n0,2026-12-08 14:25:32,44.4,4.4,0,0,"Flying over unknown terrain."\n1000,2026-12-08 14:25:33,44.4,4.4,13.1,2,"Setting new Return-To-Home altitude to 30m (98 ft). Data Recorder File Index is 76. Setting new Maximum Flight Altitude to 100m (328 ft)"\n';
  const l = parseAirdata(m);
  assert.equal(l.heightLimitSetM, 100);
  assert.equal(l.rthHeightM, 30);
  assert.equal(l.maxHeightM, 4);
  assert.equal(l.messages.length, 1); // « Flying over… » écarté
});

test('fichier qui n’est pas un export AirData', () => {
  assert.throws(() => parseAirdata('nom,prenom\na,b\n'), /AirData/);
});

test('rattachement à la sortie du jour la plus proche, doublons, bilan', () => {
  const l = parseAirdata(csv);
  const outings = [
    { id: 'a', date: '2026-12-15', location: { lat: 44.55, lon: 4.41 } },
    { id: 'b', date: '2026-12-15', location: { lat: 44.4194, lon: 4.4114 } },
    { id: 'c', date: '2026-12-14', location: { lat: 44.4194, lon: 4.4114 } },
  ];
  assert.equal(matchOuting(l, outings, distanceM).id, 'b');
  assert.equal(matchOuting(l, [outings[2]], distanceM), null);
  assert.equal(sameLog(l, { ...l }), true);
  const sum = outingSummary({ flights: [], logs: [l] });
  assert.equal(sum.flights, 1);
  assert.equal(sum.totalMs, 119900);
  assert.equal(sum.maxHeightM, 25.9);
  // Vols chronométrés dans l'app : ils restent la référence.
  assert.equal(outingSummary({ flights: [{ takeoff: '2026-12-15T13:10:00Z', landing: '2026-12-15T13:12:00Z' }], logs: [l] }).flights, 1);
});
