import { test } from 'node:test';
import assert from 'node:assert/strict';
import { customSlots, sectionsFor, setLogBattery } from '../js/rules.js';

const drone = { id: 'd1', massG: 249, cClass: 'C0' };
const outing = { id: 'o1', transport: 'voiture', checks: {}, weather: {}, flights: [] };

test('un item perso se range dans l’étape et la famille choisies', () => {
  const custom = [
    { id: 'custom.mic', label: 'Micro Bluetooth', phase: 'prep', section: 'gear', group: 'Image' },
    { id: 'custom.new', label: 'Gimbal à main', phase: 'prep', section: 'gear', group: 'Électronique' },
    { id: 'custom.old', label: 'Ancien item', phase: 'prep' },
  ];
  const secs = sectionsFor('prep', drone, outing, custom);
  const gear = secs.find((s) => s.id === 'gear');
  const ids = gear.items.map((it) => it.id);
  const lastImage = Math.max(...gear.items.map((it, k) => (it.group === 'Image' && !it.custom ? k : -1)));
  assert.equal(ids.indexOf('custom.mic'), lastImage + 1);
  assert.equal(gear.items.at(-1).group, 'Électronique');
  assert.ok(secs.find((s) => s.id === 'custom').items.some((it) => it.id === 'custom.old'));
});

test('les emplacements proposés couvrent les familles du matériel', () => {
  const slots = customSlots();
  assert.ok(slots.some((x) => x.section === 'gear' && x.group === 'Batteries et charge'));
  assert.ok(slots.every((x) => ['prep', 'site', 'closing'].includes(x.phase)));
});

test('batterie d’un vol AirData : cycle compté une fois et déplacé si on change', () => {
  const o = { flights: [], logs: [{ id: 'l1' }] };
  let bats = [{ id: 'b1', cycles: 1 }, { id: 'b2', cycles: 0 }];
  bats = setLogBattery(bats, o, 'l1', 'b1');
  assert.deepEqual(bats.map((b) => b.cycles), [2, 0]);
  bats = setLogBattery(bats, o, 'l1', 'b2');
  assert.deepEqual(bats.map((b) => b.cycles), [1, 1]);
  bats = setLogBattery(bats, o, 'l1', '');
  assert.deepEqual(bats.map((b) => b.cycles), [1, 0]);
});

test('pas de double comptage si le vol est déjà dans le journal de l’app', () => {
  const o = { flights: [{ batteryId: 'b1' }], logs: [{ id: 'l1' }] };
  const bats = setLogBattery([{ id: 'b1', cycles: 3 }], o, 'l1', 'b1');
  assert.equal(bats[0].cycles, 3);
  assert.equal(o.logs[0].batteryId, 'b1');
});
