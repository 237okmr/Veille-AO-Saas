/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert';
import { AvisSource, choisirExemple, estAttributionRecente, estOuvert, memeMarche, memeAttribution, metiersDuTitre, motCleDuTitre, preparerAccueil, regionLisible, titreAttribution, titreCourt, titreLisible } from './accueilAvis';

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

// Marchés attribués : objet extrait de titres officiels réels
assert.strictEqual(
  titreAttribution("DECISION N°08/CSPH/DG/DRHMG/SDMG/SM DU 30 DECEMBRE 2026 PORTANT ATTRIBUTION A L’ETS NEIMA DU MARCHE RELATIF A LA REALISATION DES TRAVAUX DE CONSTRUCTION D’UNE BARRIERE DE SECURITE AU CENTRE EMPLISSEUR. MO/AC: CSPH"),
  'Travaux de construction d’une barriere de sécurité au centre emplisseur'
);
assert.strictEqual(
  titreAttribution('DECISION N°355/D/MINTP DU 14/12/2026 PORTANT ATTRIBUTION DU MARCHE RELATIF A LA CONSULTATION DE GRE A GRE N° 05615-26/L DU 08/09/2026, POUR L’EXÉCUTION DES TRAVAUX D’ENTRETIEN DE LA ROUTE COMMUNALE'),
  'Travaux d’entretien de la route communale'
);
assert.strictEqual(titreAttribution('Attribution des travaux de rénovation peinture anticorrosion des barrages'), 'Travaux de rénovation peinture anticorrosion des barrages');
assert.strictEqual(titreAttribution('COMMUNIQUE N° 012/C/PSRDREN Relatif au résultat de l’Appel d’Offres n°012/AONO/PSRDREN du 04 novembre 2026'), null, 'objet absent : marché non montré');
assert.strictEqual(titreAttribution('DÉCISION D’ATTRIBUTION N° 002/DA/DG/DPK/2026 MO/AC: DPK SA'), null);

const attr = (id: string, x: Partial<AvisSource> = {}) => avis(id, {
  typePublication: 'Attribution', dateLimite: null, datePublication: '2026-12-28T00:00:00+01:00', statut: 'TRAITÉ', ...x
});
assert.ok(estAttributionRecente(attr('1'), maintenant));
assert.ok(!estAttributionRecente(avis('1'), maintenant));
assert.ok(!estAttributionRecente(attr('1', { datePublication: '2026-11-01T00:00:00+01:00' }), maintenant));
assert.ok(!estAttributionRecente(attr('1', { statut: 'DOUBLON' }), maintenant));
assert.ok(!estAttributionRecente(attr('1', { titre: 'COMMUNIQUÉ N°151 PORTANT REPORT DE LA DATE DE DÉPÔT DES OFFRES' }), maintenant));
assert.ok(!estAttributionRecente(attr('1', { titre: 'ARRETE N° 000111/A/MINMAP mettant en vigueur le Dossier Type' }), maintenant));
assert.ok(!estAttributionRecente(attr('1', { titre: 'DECISION portant pré qualification des bureaux d’études' }), maintenant));

// Décision et communiqué du même marché : un seul est montré, celui dont le montant est connu
const at = preparerAccueil(liste, { maintenant, attributions: [
  attr('1', { autorite: 'CSPH', titre: 'Travaux de construction d’une barrière de sécurité à Maroua' }),
  attr('2', { autorite: 'CSPH', titre: 'DECISION N°08 PORTANT ATTRIBUTION DU MARCHE RELATIF AUX TRAVAUX DE CONSTRUCTION D’UNE BARRIERE DE SECURITE A MAROUA', montant: 250_000_000 }),
  attr('3', { titre: 'Fourniture des réactifs du laboratoire national' })
] });
assert.deepStrictEqual(at.metiers[0].attributions.map((a) => a.id).sort(), ['2', '3']);
assert.deepStrictEqual(at.metiers.find((m) => m.code === 'BTP')?.attributions.map((a) => a.id), ['2']);
assert.deepStrictEqual(at.metiers.find((m) => m.code === 'SANTE')?.attributions.map((a) => a.id), ['3']);
assert.deepStrictEqual(d.metiers[0].attributions, [], 'sans donnée : liste vide, jamais inventée');
assert.strictEqual(at.metiers[0].total, 7, 'les attributions ne comptent pas dans les avis ouverts');
assert.ok(!memeAttribution({ ...at.metiers[0].attributions[0], autorite: 'X' }, at.metiers[0].attributions[0]));

// Mot-clé cité à l'étape « Décider »
assert.strictEqual(motCleDuTitre('Réalisation des études de diverses routes', 'ETUDES'), 'étude');
assert.strictEqual(motCleDuTitre('Gardiennage de bureaux', 'TOUS'), null);
assert.deepStrictEqual(metiersDuTitre('Entretien périodique des routes du réseau Nord'), ['BTP']);
assert.deepStrictEqual(metiersDuTitre('Construction de la Voirie et des Réseaux Divers (VRD)'), ['BTP']);
assert.strictEqual(titreAttribution('DECISION N° 655 PORTANT ATTRIBUTION DE LA LETTRE-COMMANDE RELATIVE A L’ACQUISITION DU MATERIEL, AU TITRE DE L’EXERCICE 2026'), 'Acquisition du matériel, au titre de l’exercice 2026');

console.log('✅ accueilAvis : tous les tests passent.');
