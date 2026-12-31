/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert';
import { AvisSource, choisirExemple, estOuvert, memeMarche, metiersDuTitre, preparerAccueil, regionLisible, titreCourt, titreLisible } from './accueilAvis';

const maintenant = new Date('2026-12-31T12:00:00+01:00');

// Titres courts (titres officiels réels)
assert.strictEqual(titreCourt("Travaux de rénovation de l'Hôpital de District de Ndom"), "Travaux de rénovation de l'Hôpital de District de Ndom");
assert.strictEqual(
  titreCourt("AVIS D’APPEL D'OFFRES NATIONAL OUVERT N°011/AONO/MINEPAT/PIDACC-CMR/CSPM/SPM/2026 DU 16/12/2026 POUR LA REALISATION DES TRAVAUX DE RECONSTRUCTION DE LA DIGUE SUBMERSIBLE DE LANGUI-BE DANS LA COMMUNE DE PITOA, REGION DU NORD. MO/AC: PIDACC/BN Type: Ap"),
  'Travaux de reconstruction de la digue submersible de langui-be dans la commune de Pitoa, région du Nord'
);
assert.strictEqual(
  titreCourt('Cameroun – Rails de chemin de fer – Fourniture de 691 200 mètres linéaires de rail 54 Kilogrammes'),
  'Rails de chemin de fer – Fourniture de 691 200 mètres linéaires de rail 54 Kilogrammes'
);
assert.ok(titreCourt('x'.repeat(50) + ' ' + 'mot '.repeat(60)).length <= 112);
assert.ok(titreCourt('Recrutement d’un consultant individuel pour l’élaboration d’une stratégie de communication pour le déploiement des compteurs intelligents').endsWith('communication…'));
assert.strictEqual(titreCourt(null), '');
assert.ok(!titreLisible(titreCourt('SPECIFIC PROCUREMENT NOTICE SECTOR AGRICULTURE PROCUREMENT OF GOODS')));

// Métiers : mots entiers, pluriels, ligature
assert.deepStrictEqual(metiersDuTitre("Maîtrise d’œuvre d'un immeuble"), ['ETUDES']);
assert.deepStrictEqual(metiersDuTitre('Fourniture d’équipements réseaux'), ['FOURNITURES', 'INFORMATIQUE']);
assert.deepStrictEqual(metiersDuTitre('Réponse aux pontages'), [], '« pont » ne doit pas être trouvé dans « pontages »');
assert.deepStrictEqual(metiersDuTitre('Schéma directeur informatique du Ministère des Travaux Publics'), ['INFORMATIQUE']);
assert.strictEqual(regionLisible('EXTRÊME-NORD'), 'Extrême-Nord');
assert.strictEqual(regionLisible('SERVICES CENTRAUX'), null);

const avis = (id: string, x: Partial<AvisSource> = {}): AvisSource => ({
  id, titre: `Travaux de construction numéro ${id}`, autorite: `Commune ${id}`, source: 'ARMP Cameroun', region: 'CENTRE', montant: null,
  dateLimite: '2027-01-20T10:00:00+01:00', datePublication: '2026-12-2' + id.slice(-1), dateCollecte: null,
  statut: 'TRAITÉ', typePublication: 'Appel_Offres', ...x
});

// Avis ouverts
assert.ok(estOuvert(avis('1'), maintenant));
assert.ok(!estOuvert(avis('1', { statut: 'EXPIRÉ' }), maintenant));
assert.ok(!estOuvert(avis('1', { statut: 'DOUBLON' }), maintenant));
assert.ok(!estOuvert(avis('1', { typePublication: 'Attribution' }), maintenant));
assert.ok(!estOuvert(avis('1', { dateLimiteEstimee: true }), maintenant));
assert.ok(!estOuvert(avis('1', { dateLimite: '2026-12-30T10:00:00+01:00' }), maintenant));

// Sélection : récents d'abord, un international garanti, échéance trop proche écartée mais comptée
const liste = [
  avis('1', { source: 'BEAC' }), avis('2'), avis('3'), avis('4'), avis('5'), avis('6'),
  avis('7', { dateLimite: '2027-01-01T10:00:00+01:00' })
];
const d = preparerAccueil(liste, { maintenant });
const tous = d.metiers[0];
assert.strictEqual(tous.total, 7);
assert.strictEqual(tous.internationaux, 1);
assert.deepStrictEqual(tous.avis.map((a) => a.id), ['6', '1', '5', '4']);
assert.deepStrictEqual(d.sources.map((s) => [s.source, s.nombre]), [['ARMP', 6], ['BEAC', 1]]);
assert.strictEqual(d.metiers.find((m) => m.code === 'SANTE')?.total, 0);

// Repli : jamais de total annoncé
const p = preparerAccueil(liste, { maintenant, partiel: true });
assert.ok(p.metiers.every((m) => m.total === null && m.internationaux === null));
assert.deepStrictEqual(p.sources, []);

// Même marché sur deux sources internationales, jamais au sein d'une même source
const afd = avis('1', { source: 'AFD', autorite: 'Agence Française de Développement', titre: 'Programme de résilience urbaine en Afrique (multi-pays): Appui-conseil', dateLimite: '2027-01-04T12:00:00+01:00' });
const ted = { ...afd, id: '2', source: 'TED (UE)', titre: "France – Services d'assistance technique – Programme de résilience urbaine en Afrique (multi-pays) Appui-conseil", dateLimite: '2027-01-07T12:00:00+01:00' };
assert.ok(memeMarche(afd, ted));
assert.ok(!memeMarche(afd, { ...afd, id: '3' }));
assert.ok(!memeMarche(afd, { ...ted, dateLimite: '2027-02-20T12:00:00+01:00' }));

// Exemple d'alerte : métier choisi, montant connu et modéré d'abord, repli sur tous les métiers
const ex = preparerAccueil([
  avis('1', { montant: 25_000_000_000 }), avis('2', { montant: 50_000_000 }), avis('3'),
  avis('4', { titre: 'Fourniture de médicaments', montant: 2_000_000_000 })
], { maintenant });
assert.strictEqual(choisirExemple(ex, 'BTP')?.avis.id, '2');
assert.strictEqual(choisirExemple(ex, 'SANTE')?.avis.id, '4');
const sante = preparerAccueil([
  avis('5', { titre: 'Gardiennage et surveillance des accès à l’Hôpital Général', montant: 96_000_000 }),
  avis('4', { titre: 'Fourniture des réactifs pour le suivi des patients', montant: 128_000_000 })
], { maintenant });
assert.strictEqual(choisirExemple(sante, 'SANTE')?.avis.id, '4');
assert.deepStrictEqual(choisirExemple(ex, 'INFORMATIQUE')?.metier, 'TOUS');
assert.strictEqual(choisirExemple(preparerAccueil([], { maintenant }), 'BTP'), null);

console.log('✅ accueilAvis : tous les tests passent.');
