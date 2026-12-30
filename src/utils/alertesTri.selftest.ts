/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert';
import { comparerAlertes, correspondRegion } from './alertesTri';
import { filtrerParOrigine, libelleSource, lireOrigine, origineSource } from './sources';
import { estAttribution, lireType, separerAlertes } from './attributions';
import { lireAdresses, lireProcedures, lireRegions, selectionAEnregistrer } from './profilCriteres';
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

// Attributions : combinaisons réellement présentes dans TOUS_AO au 30/12/2026
assert.ok(estAttribution({ typePublication: 'Attribution', procedure: 'AONO', dateLimite: 'N/A (Marché attribué)' }));
assert.ok(estAttribution({ typePublication: 'Attribution', procedure: 'DC', dateLimite: '01-01-1970 10:53' }));
assert.ok(estAttribution({ typePublication: 'Appel_Offres', procedure: 'ATTRIBUTION', dateLimite: '~28-09-2026 12:00' }));
assert.ok(estAttribution({ typePublication: 'Attribution', procedure: 'COMM' }));
for (const procedure of ['AONO', 'AMI', 'DC', 'AUTRE', 'DDP', 'AO', '']) {
  assert.ok(!estAttribution({ typePublication: 'Appel_Offres', procedure, dateLimite: '18-01-2027 12:00' }), procedure);
}
assert.ok(!estAttribution({}));
assert.strictEqual(lireType('ouvert'), 'OUVERT');
assert.strictEqual(lireType(undefined), null);
const mixte = [
  { source: 'ARMP Cameroun', typePublication: 'Attribution' },
  { source: 'ARMP Cameroun', typePublication: 'Appel_Offres' },
  { source: 'BAD', typePublication: 'Appel_Offres' }
];
const ouverts = separerAlertes(mixte, 'OUVERT', 'NATIONAL');
assert.deepStrictEqual(ouverts.types, { ouverts: 1, attributions: 1 });
assert.deepStrictEqual(ouverts.origines, { toutes: 2, national: 1, international: 1 });
assert.deepStrictEqual(ouverts.alertes, [mixte[1]]);
assert.strictEqual(separerAlertes(mixte, null, null).alertes.length, 3, 'sans filtre : rien ne disparaît');

// Profil client : valeurs réellement présentes dans CLIENTS au 30/12/2026
assert.deepStrictEqual(lireProcedures(['AON', 'DC', 'AOO', 'ASMI', 'AOI', 'GG']), ['AONO', 'DC', 'AMI']);
assert.deepStrictEqual(lireProcedures(['TOUS']), []);
assert.deepStrictEqual(lireProcedures(undefined), []);
assert.deepStrictEqual(lireRegions('CENTRE, Extrême-Nord'), ['Centre', 'Extrême-Nord']);
assert.deepStrictEqual(lireRegions('TOUTES'), []);
assert.strictEqual(selectionAEnregistrer(['TOUS'], []), undefined, 'TOUS inchangé : rien à envoyer');
assert.deepStrictEqual(selectionAEnregistrer(['TOUS'], ['AMI']), ['AMI'], 'TOUS ne reste pas à côté du choix');
assert.deepStrictEqual(selectionAEnregistrer(['AON', 'DC'], ['AONO', 'DC']), ['AONO', 'DC'], 'ancien code réparé');
assert.strictEqual(selectionAEnregistrer(['DC', 'AONO'], ['AONO', 'DC']), undefined);
assert.deepStrictEqual(selectionAEnregistrer(['DC'], []), ['TOUTES']);
assert.deepStrictEqual(lireAdresses('a@x.fr, b@y.fr;c@z.fr'), ['a@x.fr', 'b@y.fr', 'c@z.fr']);

console.log('alertesTri.ts, sources.ts, attributions.ts, profilCriteres.ts et score.ts : tous les tests passent');
