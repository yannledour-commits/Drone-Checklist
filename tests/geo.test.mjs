// Tests des données externes (fonctions pures) : npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { geoportailUrl, hoursForDay, reliefPoints, reliefStats, sunForDay, weatherAt, windDir, windLevel } from '../js/geo.js';
import { sectionsFor } from '../js/rules.js';

const forecast = {
  hourly: {
    time: ['2026-12-20T09:00', '2026-12-20T10:00', '2026-12-21T10:00'],
    wind_speed_10m: [12.3, 18.6, 5],
    wind_gusts_10m: [24, 41.2, 9],
    wind_speed_120m: [20, 30.4, 8],
    wind_direction_10m: [10, 225, 90],
    temperature_2m: [4.2, 6.06, 9],
    precipitation: [0, 0.2, 0],
    precipitation_probability: [10, 45, 0],
    cloud_cover: [80, 90, 10],
  },
  daily: { time: ['2026-12-20', '2026-12-21'], sunrise: ['2026-12-20T08:31', '2026-12-21T08:32'], sunset: ['2026-12-20T16:58', '2026-12-21T16:59'] },
};

test('relief : dénivelé sous le point de décollage et limite conseillée', () => {
  assert.equal(reliefPoints(45, 5).length, 17);
  const r = reliefStats([300, 280, 245, 310, 300]);
  assert.deepEqual([r.takeoff, r.min, r.max, r.drop, r.heightLimit], [300, 245, 310, 55, 65]);
  assert.equal(reliefStats([100, 120, 130]).heightLimit, 120, 'terrain plus haut : 120 m');
  assert.equal(reliefStats([]), null);
});

test('météo : heures du jour, soleil, valeurs à l’heure prévue', () => {
  assert.equal(hoursForDay(forecast, '2026-12-20').length, 2);
  assert.deepEqual(sunForDay(forecast, '2026-12-20'), { sunrise: '08:31', sunset: '16:58' });
  const w = weatherAt(forecast, '2026-12-20', 10);
  assert.equal(w.gusts, 41.2);
  assert.equal(w.wind120, 30.4);
  assert.equal(w.dir, 'SO');
  assert.equal(w.temp, 6.1);
  assert.equal(w.rainProb, 45);
  assert.equal(w.sunset, '16:58');
  assert.equal(weatherAt(forecast, '2026-12-25', 10), null);
});

test('vent : niveaux et direction', () => {
  assert.equal(windLevel(20), 'ok');
  assert.equal(windLevel(30), 'watch');
  assert.equal(windLevel(39), 'bad');
  assert.equal(windDir(0), 'N');
  assert.equal(windDir(270), 'O');
  assert.equal(windDir(350), 'N');
});

test('Géoportail centré sur le lieu', () => {
  const u = geoportailUrl(45.123456, 5.5);
  assert.match(u, /c=5\.50000,45\.12346/);
  assert.match(u, /TRANSPORTS\.DRONES\.RESTRICTIONS/);
});

test('matériel : liste selon le transport et la météo', () => {
  const drone = { massG: 249 };
  const gear = (o) => sectionsFor('prep', drone, { checks: {}, ...o }).find((s) => s.id === 'gear').items.map((i) => i.id);
  const car = gear({ transport: 'voiture' });
  const bike = gear({ transport: 'velo' });
  assert.ok(car.includes('gear.ssd') && car.includes('gear.12v'));
  assert.ok(!bike.includes('gear.ssd'));
  assert.ok(bike.includes('gear.powerbank') && bike.includes('gear.shock'));
  assert.ok(gear({}).includes('gear.ssd'), 'voiture par défaut');
  assert.ok(!car.includes('gear.cold'));
  assert.ok(gear({ weather: { temp: 3 } }).includes('gear.cold'));
  assert.ok(gear({ weather: { rainProb: 60 } }).includes('gear.rain'));
  assert.ok(!gear({ weather: { temp: '' } }).includes('gear.cold'));
});

test('étapes : chaque phase est découpée en pages distinctes', () => {
  const steps = (phase) => sectionsFor(phase, { massG: 249 }, { checks: {} }).map((s) => s.id);
  assert.deepEqual(steps('prep'), ['place', 'weather', 'admin', 'gear', 'mission']);
  assert.deepEqual(steps('site'), ['battery', 'environment', 'drone', 'camera']);
  assert.deepEqual(steps('closing'), ['after', 'summary']);
});
