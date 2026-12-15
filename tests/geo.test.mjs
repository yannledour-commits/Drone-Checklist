// Tests des données externes (fonctions pures) : npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { distanceM, geoportailUrl, ignPlace, hoursForDay, parseZoneLimit, recommendedHeight, reliefPoints, reliefStats, sunForDay, weatherAt, windDir, windLevel, zoneSummary } from '../js/geo.js';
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

test('zones officielles : lecture de la limite et hauteur conseillée (cas Lagorce)', () => {
  assert.deepEqual(parseZoneLimit('Hauteur maximale de vol de 30 m *'), { kind: 'height', max: 30 });
  assert.deepEqual(parseZoneLimit('Vol interdit *'), { kind: 'forbidden', max: 0 });
  assert.equal(parseZoneLimit(null).kind, 'other');
  // Réponse réelle de la carte DGAC/IGN au 44.41937, 4.41135 (décembre 2026).
  const agglo = { id: 'z.42423', properties: { limite: 'Vol interdit *', remarque: "Évolution interdite en espace public en agglomération sauf conformément à l'arrêté Espace." } };
  const h30 = { id: 'z.86218', properties: { limite: 'Hauteur maximale de vol de 30 m *', remarque: 'Altitude de référence de la plateforme : 99 m' } };
  const h30b = { id: 'z.86225', properties: { ...h30.properties } };
  const core = { id: 'z.88916', properties: { limite: 'Vol interdit *', remarque: 'Altitude de référence de la plateforme : 99 m' } };
  const z = zoneSummary([agglo], [agglo, h30, h30b, core]);
  assert.equal(z.maxHeight, 30);
  assert.equal(z.forbiddenHere, true);
  assert.equal(z.here.length, 1);
  assert.equal(z.near.length, 2); // doublons retirés
  assert.equal(z.here[0].label, 'Vol interdit');
  assert.deepEqual(recommendedHeight({ heightLimit: 109 }, z), { value: 30, by: 'zone' });
  assert.deepEqual(recommendedHeight({ heightLimit: 65 }, zoneSummary([], [])), { value: 65, by: 'relief' });
  assert.deepEqual(recommendedHeight(null, null), { value: 120, by: 'none' });
});

test('recherche IGN : monument et adresse précise, distance entre deux points', () => {
  const poi = ignPlace({ geometry: { coordinates: [4.416035, 44.550253] }, properties: { _type: 'poi', name: ['Château de Vogüé'], category: ['château', "zone d'habitation"], city: ['Vogüé'], postcode: ['07200'] } });
  assert.deepEqual(poi, { name: 'Château de Vogüé', detail: 'Château · Vogüé · 07200', lat: 44.550253, lon: 4.416035, kind: 'lieu' });
  const adr = ignPlace({ geometry: { coordinates: [4.411421, 44.419338] }, properties: { _type: 'address', type: 'housenumber', label: '70 Allée du Cabaretou 07150 Lagorce' } });
  assert.equal(adr.name, '70 Allée du Cabaretou 07150 Lagorce');
  assert.equal(adr.detail, 'Adresse');
  assert.equal(ignPlace({ geometry: { coordinates: [4.4, 44.4] }, properties: { _type: 'poi', name: ['Lagorce'], category: ['administratif'] } }).detail, 'Commune');
  assert.equal(distanceM({ lat: 44.41937, lon: 4.41135 }, { lat: 44.41937, lon: 4.41135 }), 0);
  const d = distanceM({ lat: 44.41937, lon: 4.41135 }, { lat: 44.419338, lon: 4.411421 });
  assert.ok(d > 3 && d < 10, `distance ${d}`);
  assert.ok(Math.abs(distanceM({ lat: 44, lon: 4 }, { lat: 45, lon: 4 }) - 111195) < 50);
});
