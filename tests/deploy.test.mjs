// Vérifie que tout ce que l'app met en cache existe et est bien publié sur GitHub Pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

test('fichiers du service worker présents et publiés', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const assets = [...sw.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]).filter(Boolean);
  const yml = readFileSync(new URL('../.github/workflows/pages.yml', import.meta.url), 'utf8');
  const copied = (yml.match(/cp -r ([^\n]*) _site\//) || [])[1].split(/\s+/);
  for (const a of assets) {
    assert.ok(existsSync(new URL(`../${a}`, import.meta.url)), `${a} manquant`);
    assert.ok(copied.includes(a.split('/')[0]), `${a} non publié par pages.yml`);
  }
});
