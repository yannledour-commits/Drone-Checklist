// Fusion de la synchronisation Dropbox : npm test
import test from 'node:test';
import assert from 'node:assert/strict';

// sync.js importe store.js, qui lit localStorage au chargement : petit substitut pour Node.
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
const { mergeStates, sameContent } = await import('../js/sync.js');
const { defaultState } = await import('../js/store.js');

const st = (over = {}) => ({ ...defaultState(), ...over });
const o = (id, extra = {}) => ({ id, date: '2026-12-15', place: id, checks: {}, ...extra });

test('premier échange : on additionne, une valeur par défaut ne remplace pas une saisie', () => {
  const ipad = st({ pilot: { ...defaultState().pilot, name: 'yann' }, outings: [o('a')], modifiedAt: '2026-12-15T08:00:00Z' });
  const iphone = st({ outings: [o('b')], modifiedAt: '2026-12-15T09:00:00Z' }); // plus récent mais profil vide
  const { state } = mergeStates(null, iphone, ipad);
  assert.equal(state.pilot.name, 'yann');
  assert.deepEqual(state.outings.map((x) => x.id).sort(), ['a', 'b']);
});

test('modifié d’un seul côté : sa version gagne ; supprimé d’un côté : supprimé', () => {
  const base = st({ outings: [o('a'), o('b')] });
  const local = st({ outings: [o('a', { place: 'Lagorce' }), o('b')], modifiedAt: '2' });
  const remote = st({ outings: [o('a')], modifiedAt: '1' }); // b supprimée sur l'autre appareil
  const { state, conflicts } = mergeStates(base, local, remote);
  assert.equal(conflicts, 0);
  assert.deepEqual(state.outings, [o('a', { place: 'Lagorce' })]);
});

test('modifié des deux côtés : la modification la plus récente gagne', () => {
  const base = st({ outings: [o('a')] });
  const local = st({ outings: [o('a', { place: 'iPad' })], modifiedAt: '2026-12-15T10:00:00Z' });
  const remote = st({ outings: [o('a', { place: 'iPhone' })], modifiedAt: '2026-12-15T11:00:00Z' });
  const r = mergeStates(base, local, remote);
  assert.equal(r.conflicts, 1);
  assert.equal(r.state.outings[0].place, 'iPhone');
});

test('rien sur Dropbox : l’état local part tel quel ; contenu identique malgré les dates', () => {
  const local = st({ outings: [o('a')] });
  assert.equal(mergeStates(null, local, null).state, local);
  assert.equal(sameContent({ ...local, modifiedAt: 'x', lastBackupAt: 'y' }, local), true);
});
