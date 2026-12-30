/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert';
import { comparerAlertes, correspondRegion } from './alertesTri';
import { filtrerParOrigine, libelleSource, lireOrigine, origineSource } from './sources';
import { formaterScore, niveauScore, scoreEnPourcentage } from './score';

const al = (id: string, score: number, dateMatch: string, dateLimite: string) => ({ id, score, dateMatch, dateLimite });
const liste = [
  al('A', 3.8, '2026-12-28 02:10', '18-01-2027 12:00'),
  al('B', 5, '2026-12-01 02:10', 'N/A (Marché attribué)'),
  al('C', 5, '2026-12-29 02:10', '07-01-2027 10:00'),
  al('D', 3, '2026-12-30 02:10', '')
];
const ordre = (sortBy: string, sortOrder: string) =>
  [...liste].sort((a, b) => comparerAlertes(a, b, sortBy, sortOrder)).map((x) => x.id).join('');

// Tris
assert.strictEqual(ordre('score', 'desc'), 'CBAD');
assert.strictEqual(ordre('score', 'asc'), 'DACB');
assert.strictEqual(ordre('deadline', 'asc'), 'CADB', 'sans date limite : en fin de liste');
assert.strictEqual(ordre('deadline', 'desc'), 'ACDB', 'sans date limite : en fin de liste aussi en décroissant');
assert.strictEqual(ordre('date', 'desc'), 'DCAB');
assert.strictEqual(ordre('date', 'asc'), 'BACD');

// Régions
assert.ok(correspondRegion('EST', 'Est'));
assert.ok(!correspondRegion('OUEST', 'Est'));
assert.ok(!correspondRegion('NORD-OUEST', 'Nord'));
assert.ok(!correspondRegion('SUD-OUEST', 'Ouest'));
assert.ok(correspondRegion('EXTRÊME-NORD', 'Extrême-Nord'));
assert.ok(correspondRegion('CENTRE, EST', 'Est'));
assert.ok(correspondRegion('Nationale', 'NATIONALE'));
assert.ok(correspondRegion('SERVICES CENTRAUX', 'Services centraux'));
assert.ok(correspondRegion('SUD', ''));

// Score sur 5
assert.strictEqual(formaterScore(4.2), '4,2 / 5');
assert.strictEqual(formaterScore(5), '5 / 5');
assert.strictEqual(formaterScore(undefined), '0 / 5');
assert.strictEqual(niveauScore(4.2), 'fort');
assert.strictEqual(niveauScore(3.8), 'moyen');
assert.strictEqual(niveauScore(2.9), 'faible');
assert.strictEqual(scoreEnPourcentage(4.2), 84);

// Sources : noms réellement présents dans TOUS_AO au 30/12/2026
for (const s of ['ARMP Cameroun', 'COLEPS']) assert.strictEqual(origineSource(s), 'NATIONAL', s);
for (const s of ['AFD', 'BAD', 'BEAC', 'Banque Africaine de Développement', 'DevelopmentAid', 'OAPI', 'ONU', 'TED (UE)']) {
  assert.strictEqual(origineSource(s), 'INTERNATIONAL', s);
}
assert.strictEqual(origineSource(''), null);
assert.strictEqual(libelleSource('ARMP Cameroun'), 'ARMP');
assert.strictEqual(libelleSource('TED (UE)'), 'Union européenne');
assert.strictEqual(libelleSource('Banque Africaine de Développement'), 'BAD');
assert.strictEqual(libelleSource('OAPI'), 'OAPI');
assert.strictEqual(lireOrigine('international'), 'INTERNATIONAL');
assert.strictEqual(lireOrigine('TOUS'), null);
const parSource = [{ source: 'ARMP Cameroun' }, { source: 'BAD' }, { source: '' }];
assert.deepStrictEqual(filtrerParOrigine(parSource, 'INTERNATIONAL'), {
  origines: { toutes: 3, national: 1, international: 1 },
  alertes: [{ source: 'BAD' }]
});
assert.strictEqual(filtrerParOrigine(parSource, null).alertes.length, 3);

console.log('alertesTri.ts, sources.ts et score.ts : tous les tests passent');
