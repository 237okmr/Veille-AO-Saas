/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { joursRestantsDouala, parserDateLimite } from './dates';
import { libelleSource, origineSource } from './sources';

/**
 * Avis montrés sur la page d'accueil publique : tri par métier, total par source, titre court.
 * Fonctions pures, sans IA ni accès réseau. Les titres sont raccourcis, jamais réécrits.
 */

export type MetierAccueil = 'TOUS' | 'BTP' | 'ETUDES' | 'FOURNITURES' | 'INFORMATIQUE' | 'SANTE';

/** Champs publics d'un avis, tels que lus dans la copie Supabase ou le radar public. */
export interface AvisSource {
  id: string;
  titre?: string | null;
  autorite?: string | null;
  region?: string | null;
  source?: string | null;
  montant?: number | null;
  dateLimite?: string | null;
  dateLimiteEstimee?: boolean | null;
  datePublication?: string | null;
  dateCollecte?: string | null;
  statut?: string | null;
  typePublication?: string | null;
  procedure?: string | null;
}

export interface AvisAccueil {
  id: string;
  titre: string;
  titreOfficiel: string;
  autorite: string;
  region: string | null;
  source: string;
  international: boolean;
  montantFcfa: number | null;
  dateLimite: string;
}

/** Marché attribué récent, montré à l'étape « S'associer ». Le nom du titulaire se lit dans l'avis officiel. */
export interface AttributionAccueil {
  id: string;
  titre: string;
  titreOfficiel: string;
  autorite: string;
  source: string;
  international: boolean;
  montantFcfa: number | null;
  datePublication: string;
}

export interface MetierResume {
  code: MetierAccueil;
  /** null : total inconnu (données de repli). */
  total: number | null;
  internationaux: number | null;
  avis: AvisAccueil[];
  /** Marchés attribués récents ; vide si aucun n'est assez lisible ou si les données sont partielles. */
  attributions: AttributionAccueil[];
}

export interface DonneesAccueil {
  /** true : seuls quelques avis récents sont connus, aucun total n'est donné. */
  partiel: boolean;
  metiers: MetierResume[];
  sources: { source: string; international: boolean; nombre: number }[];
  derniereCollecte: string | null;
}

export const AVIS_PAR_METIER = 4;
export const ATTRIBUTIONS_PAR_METIER = 3;
/** Au-delà, un marché attribué n'est plus présenté comme récent. */
export const JOURS_ATTRIBUTION = 30;
const JOURS_MINIMUM = 3;
const STATUTS_NON_OUVERTS = ['expire', 'doublon', 'rejete', 'archive'];

/** Mêmes mots-clés que l'inscription pilote (SAAS_PILOTE_MOTS_CLES, SaaS_25_PiloteAuto.gs). */
const MOTS_CLES: Record<Exclude<MetierAccueil, 'TOUS'>, string> = {
  BTP: "travaux, construction, bâtiment, route, voirie, génie civil, réhabilitation, assainissement, pont, forage, adduction d'eau, aménagement",
  ETUDES: "étude, consultant, assistance technique, maîtrise d'œuvre, audit, expertise, diagnostic, supervision, contrôle des travaux",
  FOURNITURES: 'fourniture, acquisition, équipement, matériel, mobilier, véhicule, consommables, approvisionnement, livraison',
  INFORMATIQUE: "informatique, logiciel, système d'information, numérique, réseau, hébergement, maintenance informatique, digitalisation, cybersécurité, télécommunication",
  SANTE: 'santé, médicament, équipement médical, hôpital, laboratoire, vaccin, dispositif médical, centre de santé, réactifs'
};

export const METIERS: MetierAccueil[] = ['TOUS', 'BTP', 'ETUDES', 'FOURNITURES', 'INFORMATIQUE', 'SANTE'];

/** Minuscules, sans accents ni ligatures, apostrophes droites, espaces simples. */
function normaliser(v?: string | null): string {
  return (v || '')
    .replace(/œ/gi, 'oe')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘`]/g, "'")
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Un mot-clé est cherché en mots entiers, au singulier ou au pluriel (« s » ou « x »). */
const MOTIFS = (Object.keys(MOTS_CLES) as Exclude<MetierAccueil, 'TOUS'>[]).map((code) => {
  const mots = MOTS_CLES[code].split(',').map((m) => normaliser(m).split(' ').map((x) => `${x}[sx]?`).join(' '));
  return { code, motif: new RegExp(`(?:^|[^a-z])(?:${mots.join('|')})(?![a-z])`) };
});

/** Titre normalisé, sans le nom du ministère (il ne dit rien de l'objet) ni les réseaux routiers ou divers (VRD), qui ne sont pas informatiques. */
const titrePourMetier = (titre?: string | null) => normaliser(titre)
  .replace(/ministere des travaux publics/g, ' ')
  .replace(/(routes?) (?:du|des) reseaux?/g, '$1')
  .replace(/reseaux? (?:routiers?|divers)/g, ' ');

/** Métiers dont au moins un mot-clé figure dans le titre. Un avis peut en avoir plusieurs, ou aucun. */
export function metiersDuTitre(titre?: string | null): Exclude<MetierAccueil, 'TOUS'>[] {
  const t = titrePourMetier(titre);
  return MOTIFS.filter((m) => m.motif.test(t)).map((m) => m.code);
}

/** Premier mot-clé du métier trouvé dans le titre (tous métiers confondus si « TOUS »), ou null. */
export function motCleDuTitre(titre: string, metier: MetierAccueil): string | null {
  const t = titrePourMetier(titre);
  let trouve: string | null = null;
  let rang = Infinity;
  (Object.keys(MOTS_CLES) as Exclude<MetierAccueil, 'TOUS'>[])
    .filter((code) => metier === 'TOUS' || code === metier)
    .flatMap((code) => MOTS_CLES[code].split(',').map((m) => m.trim()))
    .forEach((mot) => {
      const i = t.search(new RegExp(`(?:^|[^a-z])${normaliser(mot).split(' ').map((x) => `${x}[sx]?`).join(' ')}(?![a-z])`));
      if (i >= 0 && i < rang) { rang = i; trouve = mot; }
    });
  return trouve;
}

/** Même règle que le radar public : appel d'offres, statut ouvert, date limite ferme et à venir. */
export function estOuvert(a: AvisSource, maintenant: Date = new Date()): boolean {
  if (a.typePublication && normaliser(a.typePublication) !== 'appel_offres') return false;
  if (STATUTS_NON_OUVERTS.includes(normaliser(a.statut)) || a.dateLimiteEstimee) return false;
  const limite = parserDateLimite(a.dateLimite);
  return limite !== null && limite.getTime() > maintenant.getTime();
}

const REGIONS = ['Adamaoua', 'Centre', 'Est', 'Extrême-Nord', 'Littoral', 'Nord', 'Nord-Ouest', 'Ouest', 'Sud', 'Sud-Ouest'];

/** Nom de région lisible, ou null si l'avis n'en désigne aucune (« SERVICES CENTRAUX », « Nationale »). */
export function regionLisible(region?: string | null): string | null {
  const r = normaliser(region);
  return REGIONS.find((x) => normaliser(x) === r) || null;
}

/** Sigles d'administrations dont le nom complet est officiel et stable. Les autres restent tels quels. */
const AUTORITES: Record<string, string> = {
  MINTP: 'Ministère des Travaux publics',
  MINSANTE: 'Ministère de la Santé publique',
  MINFI: 'Ministère des Finances',
  MINDDEVEL: 'Ministère de la Décentralisation et du Développement local',
  MINHDU: "Ministère de l'Habitat et du Développement urbain",
  MINFOF: 'Ministère des Forêts et de la Faune',
  MINCOMMERCE: 'Ministère du Commerce'
};

function autoriteLisible(autorite?: string | null): string {
  const a = (autorite || '').replace(/\s+/g, ' ').trim();
  return AUTORITES[a] || a.replace(/\(([a-z]{2,8})\)$/, (_m, x: string) => `(${x.toUpperCase()})`);
}

/** Accents perdus par les titres saisis en capitales (typographie seulement, aucun mot changé). */
const ACCENTS: [RegExp, string][] = ([
  ['rehabilitation', 'réhabilitation'], ['amenagement', 'aménagement'], ['equipement', 'équipement'], ['controle', 'contrôle'],
  ['etude', 'étude'], ['execution', 'exécution'], ['realisation', 'réalisation'], ['batiment', 'bâtiment'], ['region', 'région'],
  ['ministere', 'ministère'], ['societe', 'société'], ['reseau', 'réseau'], ['developpement', 'développement'], ['numerique', 'numérique'],
  ['geotechnique', 'géotechnique'], ['chaussee', 'chaussée'], ['troncon', 'tronçon'], ['metier', 'métier'], ['mobilite', 'mobilité'],
  ['maitrise', 'maîtrise'], ['education', 'éducation'], ['ecosysteme', 'écosystème'], ['electrification', 'électrification'],
  ['departement', 'département'], ['foret', 'forêt'], ['generale', 'générale'], ['materiel', 'matériel'], ['vehicule', 'véhicule'],
  ['autorite', 'autorité'], ['selection', 'sélection'], ['elaboration', 'élaboration'], ['hebergement', 'hébergement'],
  ['sante', 'santé'], ['securite', 'sécurité'], ['hopital', 'hôpital'], ['energie', 'énergie']
] as [string, string][]).map(([sans, avec]) => [new RegExp(`(^|[^a-zà-ÿ])${sans}(?=[sx]?(?:[^a-zà-ÿ]|$))`, 'g'), `$1${avec}`]);

/** Remet en minuscules un titre écrit en capitales, en gardant sigles, codes et noms de lieux. */
function sansCapitales(t: string): string {
  const lettres = t.replace(/[^A-Za-zÀ-ÿ]/g, '');
  const capitales = lettres.replace(/[^A-ZÀ-ÖØ-Þ]/g, '');
  if (!lettres || capitales.length / lettres.length < 0.6) return t;
  // Sigles : mots entre parenthèses et mots avec un chiffre, repérés avant de passer en minuscules
  const sigles = new Set<string>();
  for (const m of t.matchAll(/\(([A-ZÀ-Þ][A-ZÀ-Þ0-9-]{1,11})\)/g)) sigles.add(m[1]);
  const lieu = /((?:communes?|villes?|départements?|régions?|arrondissements?|localités?|quartier|lieu-dit)\s+(?:de\s+la\s+|de\s+l['’]\s*|de\s+|du\s+|d['’]\s*)?)([a-zà-ÿ][a-zà-ÿ-]+)/g;
  let s = t.toLowerCase();
  ACCENTS.forEach(([motif, avec]) => { s = s.replace(motif, avec); });
  s = s.replace(/(^|\s)a(?=\s+(?:la|l['’]|usage|bons)(?:[^a-zà-ÿ]|$))/g, '$1à').replace(lieu, (_m, avant: string, nom: string) =>
    avant + nom.split('-').map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join('-'));
  s = s.replace(/[a-zà-ÿ]*\d[a-zà-ÿ0-9]*/g, (m) => m.toUpperCase());
  sigles.forEach((g) => { s = s.replace(new RegExp(`(^|[^a-zà-ÿ])${g.toLowerCase()}(?![a-zà-ÿ])`, 'g'), `$1${g}`); });
  return s.replace(/\bcameroun\b/g, 'Cameroun');
}

const LONGUEUR_MAX = 110;

/** Petits mots de liaison laissés en fin de titre par une coupure. */
const ORPHELINS = /(?:\s+(?:dans|en|et|de|du|des|les?|la|l|d|à|au|aux|pour|sur|par|the|of|to|in|for|and))+$/i;

/** En-tête administratif resté en place : l'objet du marché n'a pas pu être isolé. */
const ILLISIBLE = /^(?:avis\b|appel d|open national|internal tender|specific procurement|demande de cotation|dossier\b|aon\b|info@|n\s*°)|section 0/i;

/** Faux si le titre court reste un en-tête administratif : l'avis est compté mais pas mis en vitrine. */
export function titreLisible(titre: string): boolean {
  return !ILLISIBLE.test(titre);
}

/**
 * Titre court : retire l'en-tête administratif (« AVIS D'APPEL D'OFFRES … N° … DU … POUR »),
 * les mentions de fin et les capitales. Si rien d'utile ne reste, garde le titre officiel.
 */
export function titreCourt(titreOfficiel?: string | null): string {
  const origine = (titreOfficiel || '').replace(/\s+/g, ' ').trim();
  let t = origine
    .split(/\s*(?:-{4,}|MO\/AC\s*:|\bFINANCEMENT\s*:|\bType\s*:\s*Ap)/)[0]
    .replace(/^\p{Lu}[\p{L}' -]{2,25} – (?=\p{Lu}[^–]* – )/u, '')   // « Pays – Catégorie – Objet » du journal de l'UE
    .trim();

  const enTete = /^(?:dossier\b|avis\b|appel\b|open\b|internal\b|sélection\b|consultation\b|demande de cotation\b|n\s*[°o0]\s*[\dA-Z])/i;
  if (enTete.test(t)) {
    const objet = t.match(/(?:^|[\s,\d_])(?:pour|relati(?:f|ve)s?\s+(?:à|a|au|aux)|portant(?:\s+sur)?|en vue d(?:e|u|es)|for)\s+(?=\S)/i);
    if (objet && objet.index !== undefined) {
      const reste = t.slice(objet.index + objet[0].length).trim();
      if (reste.length >= 15) t = reste;
    }
  }

  t = sansCapitales(t)
    .replace(/^[\s,;:.–-]+/, '')
    .replace(/(?:\s*,)+/g, ',')
    .replace(/^(?:l['’]\s*(?:ex[ée]cution|r[ée]alisation)|la\s+r[ée]alisation)\s+(?:des|de)\s+(?=travaux|études|etudes)/i, '')
    .replace(/^(?:les?|la|the)\s+|^l['’]\s*/i, '')
    .replace(/[\s,;:.–-]+$/, '')
    .trim();
  if (t.length < 12) t = origine;
  // Titre déjà coupé à la source (« … dans l ») : retire le mot orphelin et le signale
  const sansOrphelin = t.replace(ORPHELINS, '');
  if (sansOrphelin !== t) t = sansOrphelin + '…';

  if (t.length > LONGUEUR_MAX) {
    const coupe = t.slice(0, LONGUEUR_MAX);
    t = coupe.slice(0, Math.max(coupe.lastIndexOf(' '), 60)).replace(/[\s,;:.–-]+$/, '').replace(ORPHELINS, '') + '…';
  }
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const temps = (v?: string | null) => parserDateLimite(v)?.getTime() ?? -Infinity;

function plusRecent(a: AvisSource, b: AvisSource): number {
  const pa = temps(a.datePublication), pb = temps(b.datePublication);
  if (pa !== pb) return pb > pa ? 1 : -1;
  const ca = temps(a.dateCollecte), cb = temps(b.dateCollecte);
  return ca === cb ? 0 : cb > ca ? 1 : -1;
}

/**
 * Même marché publié par deux sources internationales (ex. AFD et journal de l'UE) : même acheteur,
 * échéances à 7 jours près et titres très proches. Volontairement strict : jamais deux avis d'une même source.
 */
export function memeMarche(a: AvisSource, b: AvisSource): boolean {
  if (libelleSource(a.source) === libelleSource(b.source)) return false;
  if (origineSource(a.source) !== 'INTERNATIONAL' || origineSource(b.source) !== 'INTERNATIONAL') return false;
  if (!normaliser(a.autorite) || normaliser(a.autorite) !== normaliser(b.autorite)) return false;
  if (Math.abs(temps(a.dateLimite) - temps(b.dateLimite)) > 7 * 86400000) return false;
  const mots = (x: AvisSource) => new Set(normaliser(x.titre).split(/[^a-z0-9]+/).filter((m) => m.length >= 4));
  const ma = mots(a), mb = mots(b);
  const [petit, grand] = ma.size <= mb.size ? [ma, mb] : [mb, ma];
  if (petit.size < 4) return false;
  return [...petit].filter((m) => grand.has(m)).length / petit.size >= 0.6;
}

function versAccueil(a: AvisSource): AvisAccueil {
  return {
    id: a.id,
    titre: titreCourt(a.titre),
    titreOfficiel: (a.titre || '').trim(),
    autorite: autoriteLisible(a.autorite),
    region: regionLisible(a.region),
    source: libelleSource(a.source),
    international: origineSource(a.source) === 'INTERNATIONAL',
    montantFcfa: typeof a.montant === 'number' && Number.isFinite(a.montant) && a.montant > 0 ? a.montant : null,
    dateLimite: a.dateLimite || ''
  };
}

/**
 * Les plus récents d'abord, avec au moins un avis international (en 2e place) si le métier en a un.
 * Titres illisibles et deuxième avis d'un même acheteur ne servent qu'à compléter la liste.
 */
function choisir(avis: AvisSource[], maintenant: Date): AvisAccueil[] {
  const aTemps = avis.filter((a) => (joursRestantsDouala(a.dateLimite, maintenant) ?? 0) >= JOURS_MINIMUM);
  const estInter = (a: AvisSource) => origineSource(a.source) === 'INTERNATIONAL';
  const lisibles = aTemps.filter((a) => titreLisible(titreCourt(a.titre)));
  const acheteurs = new Set<string>();
  const varies = lisibles.filter((a) => {
    const cle = normaliser(a.autorite);
    if (cle && acheteurs.has(cle)) return false;
    acheteurs.add(cle);
    return true;
  });
  const tete = [...new Set([...varies, ...lisibles, ...aTemps])].slice(0, AVIS_PAR_METIER);
  const inter = lisibles.find(estInter);
  if (inter && !tete.some(estInter)) {
    tete.splice(1, 0, inter);
    tete.length = Math.min(tete.length, AVIS_PAR_METIER);
  }
  return tete.map(versAccueil);
}

// ---------------------------------------------------------------------------
// Marchés attribués
// ---------------------------------------------------------------------------

/** Publications classées « Attribution » qui n'annoncent pas un marché attribué. */
const PAS_UNE_ATTRIBUTION = /report de la date|\barretes? n|pre.?qualif|manifestations? d'interet|\b[ad]mi\b|annul|infructu|additif|rectificat|liste restreinte|intention d'attribution/;

/** Un marché réellement attribué, publié depuis moins de 30 jours. */
export function estAttributionRecente(a: AvisSource, maintenant: Date = new Date()): boolean {
  if (normaliser(a.typePublication) !== 'attribution' || normaliser(a.procedure) === 'ami') return false;
  if (['doublon', 'rejete'].includes(normaliser(a.statut)) || PAS_UNE_ATTRIBUTION.test(normaliser(a.titre))) return false;
  const publie = parserDateLimite(a.datePublication);
  if (!publie) return false;
  const age = (maintenant.getTime() - publie.getTime()) / 86400000;
  return age >= -1 && age <= JOURS_ATTRIBUTION;
}

const ORPHELINS_COUPES = /(?:\s+(?:dans|en|et|de|du|des|les?|la|à|au|aux|pour|sur|par))+…$/i;

/** Titre coupé à 250 caractères par la collecte : le dernier mot est alors incomplet. */
const LONGUEUR_COUPEE = 240;
const PROCEDURE = /^(?:l['’]\s*|la |le |les |une? )?(?:avis|appel|consultation|demande|dossier|march[ée]s?|lettre|publication|r[ée]sultats?|attribution|d[ée]cision|communiqu[ée]|notification|invitation|proc[ée]dure)(?![a-zà-ÿ])/i;

/**
 * Objet d'un marché attribué, sans « DECISION N° … PORTANT ATTRIBUTION … ».
 * Rend null si l'objet n'est pas écrit dans le titre : le marché n'est alors pas montré.
 */
export function titreAttribution(titreOfficiel?: string | null): string | null {
  const origine = (titreOfficiel || '').replace(/\s+/g, ' ').trim();
  let t = origine.split(/\s*(?:-{4,}|MO\/AC\s*:|\bFINANCEMENT\s*:)/)[0].trim();
  if (t === origine && origine.length >= LONGUEUR_COUPEE) t = t.replace(/\s+\S*$/, '') + '…';
  // « Résultats du recrutement … », « Attribution des travaux … » : l'objet suit directement
  t = t.replace(/^(?:publication des )?r[ée]sultats? (?:du |des |de la |de l['’]\s*)(?=recrutement|travaux)/i, '')
    .replace(/^attribution (?:du |des |de la |de l['’]\s*)(?=travaux|fourniture|r[ée]alisation|ex[ée]cution)/i, '');
  for (let i = 0; i < 4 && PROCEDURE.test(t); i++) {
    const objet = t.match(/[\s,\d](?:pour|relati(?:f|ve)s?\s+(?:à|a|au|aux))\s+(?=\S)/i);
    if (!objet || objet.index === undefined) return null;
    t = t.slice(objet.index + objet[0].length).trim();
  }
  if (PROCEDURE.test(t)) return null;
  t = titreCourt(t.replace(/, (?:à|a) (?:la |l['’]\s*)|, aux? (?!titre)/gi, ', '))
    .replace(/(?:\s+(?:de|d['’]))?\s*(?:deux|trois|quatre|certaine?s|un|une)…$/i, '…')
    .replace(ORPHELINS_COUPES, '…')
    .replace(/[\s,;:]+…$/, '…');
  return t.length >= 20 && titreLisible(t) ? t : null;
}

const enCapitales = (t?: string | null) => (t || '').replace(/[^A-ZÀ-ÖØ-Þ]/g, '').length > (t || '').replace(/[^a-zà-ÿ]/g, '').length;

/** Même marché publié deux fois (« décision » puis « communiqué ») : même acheteur, 7 jours, objets proches. */
export function memeAttribution(a: AttributionAccueil, b: AttributionAccueil): boolean {
  if (normaliser(a.autorite) !== normaliser(b.autorite)) return false;
  if (Math.abs(temps(a.datePublication) - temps(b.datePublication)) > 7 * 86400000) return false;
  const mots = (x: string) => new Set(normaliser(x).split(/[^a-z0-9]+/).filter((m) => m.length >= 4));
  const [petit, grand] = [mots(a.titre), mots(b.titre)].sort((x, y) => x.size - y.size);
  return petit.size > 0 && [...petit].filter((m) => grand.has(m)).length / petit.size >= 0.8;
}

/** Marchés attribués récents et lisibles, sans doublon : montant connu, puis titre non écrit en capitales, d'abord retenus. */
function preparerAttributions(lignes: AvisSource[], maintenant: Date): AttributionAccueil[] {
  const gardes: AttributionAccueil[] = [];
  lignes
    .filter((a) => (a.source || '').trim() && estAttributionRecente(a, maintenant))
    .map((a) => ({ a, titre: titreAttribution(a.titre) }))
    .filter((x): x is { a: AvisSource; titre: string } => x.titre !== null)
    .sort((x, y) => Number(!x.a.montant) - Number(!y.a.montant) || Number(enCapitales(x.a.titre)) - Number(enCapitales(y.a.titre)))
    .forEach(({ a, titre }) => {
      const base = versAccueil(a);
      const x: AttributionAccueil = {
        id: a.id, titre, titreOfficiel: base.titreOfficiel, autorite: base.autorite, source: base.source,
        international: base.international, montantFcfa: base.montantFcfa, datePublication: a.datePublication || ''
      };
      if (!gardes.some((g) => memeAttribution(g, x))) gardes.push(x);
    });
  return gardes.sort((x, y) => temps(y.datePublication) - temps(x.datePublication));
}

/** Les plus récents d'abord, un par acheteur tant que c'est possible. */
function choisirAttributions(liste: AttributionAccueil[]): AttributionAccueil[] {
  const premiers = liste.filter((a, i) => liste.findIndex((b) => normaliser(b.autorite) === normaliser(a.autorite)) === i);
  return [...new Set([...premiers, ...liste])]
    .slice(0, ATTRIBUTIONS_PAR_METIER)
    .sort((x, y) => temps(y.datePublication) - temps(x.datePublication));
}

/**
 * Prépare les données de l'accueil. Avec partiel = true (repli sur les quelques avis du radar),
 * aucun total n'est annoncé : il serait faux.
 */
export function preparerAccueil(
  lignes: AvisSource[],
  options: { partiel?: boolean; derniereCollecte?: string | null; maintenant?: Date; attributions?: AvisSource[] } = {}
): DonneesAccueil {
  const maintenant = options.maintenant || new Date();
  const partiel = options.partiel === true;
  const ouverts: AvisSource[] = [];
  lignes
    .filter((a) => (a.titre || '').trim() && (a.source || '').trim() && estOuvert(a, maintenant))
    .sort(plusRecent)
    .forEach((a) => { if (!ouverts.some((b) => memeMarche(a, b))) ouverts.push(a); });

  const attribues = preparerAttributions(options.attributions || [], maintenant);
  const metiersParAvis = new Map(ouverts.map((a) => [a, metiersDuTitre(a.titre)] as const));
  const metiers = METIERS.map((code): MetierResume => {
    const liste = code === 'TOUS' ? ouverts : ouverts.filter((a) => metiersParAvis.get(a)?.includes(code));
    return {
      code,
      total: partiel ? null : liste.length,
      internationaux: partiel ? null : liste.filter((a) => origineSource(a.source) === 'INTERNATIONAL').length,
      avis: choisir(liste, maintenant),
      attributions: choisirAttributions(code === 'TOUS' ? attribues : attribues.filter((a) => metiersDuTitre(a.titre).includes(code)))
    };
  });

  const compte = new Map<string, { source: string; international: boolean; nombre: number }>();
  if (!partiel) {
    ouverts.forEach((a) => {
      const source = libelleSource(a.source);
      const c = compte.get(source) || { source, international: origineSource(a.source) === 'INTERNATIONAL', nombre: 0 };
      c.nombre++;
      compte.set(source, c);
    });
  }

  return {
    partiel,
    metiers,
    sources: [...compte.values()].sort((x, y) => y.nombre - x.nombre || x.source.localeCompare(y.source)),
    derniereCollecte: options.derniereCollecte || null
  };
}

/** Position du premier mot-clé du métier dans le titre : plus il est tôt, plus l'objet parle du métier. */
function rangMotCle(titre: string, metier: MetierAccueil): number {
  const t = normaliser(titre);
  const rangs = MOTIFS.filter((m) => metier === 'TOUS' || m.code === metier).map((m) => t.search(m.motif)).filter((r) => r >= 0);
  return rangs.length ? Math.min(...rangs) : Number.MAX_SAFE_INTEGER;
}

/**
 * Avis réel servant d'exemple d'alerte pour un métier : de préférence avec un montant connu et inférieur
 * à 1 milliard FCFA, plus parlant pour une PME, puis celui dont le titre commence au plus près du métier
 * (un marché de réactifs plutôt que le gardiennage d'un hôpital). Sans avis pour ce métier, un avis tous métiers est pris.
 */
export function choisirExemple(donnees: DonneesAccueil, metier: MetierAccueil): { avis: AvisAccueil; metier: MetierAccueil } | null {
  for (const code of [metier, 'TOUS'] as MetierAccueil[]) {
    const liste = [...(donnees.metiers.find((m) => m.code === code)?.avis || [])]
      .sort((a, b) => rangMotCle(a.titre, code) - rangMotCle(b.titre, code));
    const avis = liste.find((a) => a.montantFcfa !== null && a.montantFcfa < 1_000_000_000)
      || liste.find((a) => a.montantFcfa !== null)
      || liste[0];
    if (avis) return { avis, metier: code };
  }
  return null;
}
