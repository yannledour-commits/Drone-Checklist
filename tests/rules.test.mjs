// Tests de la logique métier : npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applies, applyBatteryCycles, classLost, effectiveSubcat, isDone, outingSummary,
  phaseProgress, reminders, sectionsFor, validateBackup, fmtDuration,
} from '../js/rules.js';

const mini = { id: 'd1', model: 'DJI Mini 5 Pro', droneClass: 'C0', massG: 249, plusLosesClass: true, firmwareCheckedAt: '2026-12-01' };
const heavy = { ...mini, id: 'd2', model: 'Gros drone', massG: 900, plusLosesClass: false };
const outing = (extra = {}) => ({ id: 'o1', subcategory: 'A1', battery: '', checks: {}, flights: [], shots: [], ...extra });
const ids = (phase, d, o) => sectionsFor(phase, d, o).flatMap((s) => s.items.map((i) => i.id));

test('batterie Plus : la classe C0 est perdue et le vol passe en A3', () => {
  assert.equal(classLost(mini, outing({ battery: 'standard' })), false);
  assert.equal(effectiveSubcat(mini, outing({ battery: 'standard' })), 'A1');
  assert.equal(classLost(mini, outing({ battery: 'plus' })), true);
  assert.equal(effectiveSubcat(mini, outing({ battery: 'plus' })), 'A3');
});

test('items A3 affichés seulement avec la batterie Plus', () => {
  assert.ok(!ids('site', mini, outing({ battery: 'standard' })).includes('site.a3-150m'));
  assert.ok(ids('site', mini, outing({ battery: 'plus' })).includes('site.a3-150m'));
  assert.ok(ids('prep', mini, outing({ battery: 'plus' })).includes('prep.training-plus'));
});

test('enregistrement du drone et signalement électronique masqués sous 800 g', () => {
  const light = ids('prep', mini, outing());
  assert.ok(!light.includes('prep.registration'));
  assert.ok(!light.includes('prep.remoteid'));
  assert.ok(light.includes('prep.operator'), 'enregistrement exploitant toujours demandé');
  const big = ids('prep', heavy, outing());
  assert.ok(big.includes('prep.registration'));
  assert.ok(applies({ when: { minMassG: 800 } }, heavy, outing()));
});

test('un item est réglé s’il est coché ou justifié', () => {
  const o = outing({ checks: { a: { checked: true }, b: { na: true, reason: 'terrain public' }, c: { na: true, reason: '' } } });
  assert.equal(isDone(o, 'a'), true);
  assert.equal(isDone(o, 'b'), true);
  assert.equal(isDone(o, 'c'), false);
  assert.equal(isDone(o, 'z'), false);
});

test('la question batterie bloque l’étape sur site', () => {
  const o = outing();
  const all = {};
  for (const id of ids('site', mini, o)) all[id] = { checked: true };
  o.checks = all;
  assert.equal(phaseProgress('site', mini, o).blockingCount, 1);
  o.battery = 'standard';
  assert.equal(phaseProgress('site', mini, o).blockingCount, 0);
  // Passer en Plus ajoute des items bloquants non cochés.
  o.battery = 'plus';
  assert.equal(phaseProgress('site', mini, o).blockingCount, 2);
});

test('items personnels ajoutés à la bonne phase', () => {
  const custom = [{ id: 'custom.x', label: 'Prévenir le club', phase: 'prep', blocking: true }];
  const s = sectionsFor('prep', mini, outing(), custom);
  assert.equal(s.at(-1).title, 'Mes items');
  assert.ok(phaseProgress('prep', mini, outing(), custom).blocking.some((i) => i.id === 'custom.x'));
  assert.ok(!sectionsFor('site', mini, outing(), custom).some((x) => x.id === 'custom'));
});

test('bilan et cycles de batterie à la clôture', () => {
  const o = outing({
    flights: [
      { batteryId: 'b1', takeoff: '2026-12-20T13:00:00Z', landing: '2026-12-20T13:20:00Z', events: [{ type: 'wind' }, { type: 'shot' }] },
      { batteryId: 'b2', takeoff: '2026-12-20T13:30:00Z', landing: '2026-12-20T13:51:00Z', events: [] },
      { batteryId: 'b1', takeoff: '2026-12-20T14:00:00Z', landing: '2026-12-20T14:10:00Z', events: [{ type: 'person' }] },
    ],
    shots: [{ done: true }, { done: false }],
  });
  const s = outingSummary(o);
  assert.equal(s.flights, 3);
  assert.equal(s.totalMs, 51 * 60000);
  assert.equal(s.alerts, 2);
  assert.deepEqual(s.batteryUse, { b1: 2, b2: 1 });
  const bats = applyBatteryCycles([{ id: 'b1', cycles: 12 }, { id: 'b2', cycles: 9 }, { id: 'b3', cycles: 4 }], s.batteryUse);
  assert.deepEqual(bats.map((b) => b.cycles), [14, 10, 4]);
});

test('rappels : assurance proche, firmware ancien, pas de sauvegarde', () => {
  const now = new Date('2026-12-15T12:00:00Z').getTime();
  const st = {
    pilot: { operatorNumber: 'FRA123', insuranceExpiry: '2027-01-07' },
    drones: [{ ...mini, firmwareCheckedAt: '2026-11-01T00:00:00Z' }],
    batteries: [],
    settings: {},
    lastBackupAt: '',
  };
  const txt = reminders(st, now).map((r) => r.text).join(' | ');
  assert.match(txt, /Assurance.*23 jours/);
  assert.match(txt, /Firmware.*44 jours/);
  assert.match(txt, /Aucune sauvegarde/);
  assert.doesNotMatch(txt, /exploitant/);
});

test('import : refuse un fichier qui n’est pas une sauvegarde', () => {
  assert.throws(() => validateBackup({ foo: 1 }));
  assert.throws(() => validateBackup({ app: 'drone-checklist', state: { outings: 'x' } }));
  assert.deepEqual(validateBackup({ app: 'drone-checklist', state: { outings: [] } }), { outings: [] });
});

test('format du chrono', () => {
  assert.equal(fmtDuration(754000), '12:34');
  assert.equal(fmtDuration(3723000), '1:02:03');
});
