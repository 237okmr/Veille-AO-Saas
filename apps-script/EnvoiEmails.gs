// >>> FICHIER : EnvoiEmails.gs <<< (à coller dans l'onglet du même nom)
/**
 * ============================================================================
 * SCRIPT 3 : DISTRIBUTION DES ALERTES V8.0
 * ============================================================================
 * Nouveauté V8.0 (LOT E-MAILS) : nouvelle présentation, validée sur maquette. Expéditeur
 * « Market Advisor CM », bouton vers la plateforme en haut, 3 cartes puis des lignes courtes,
 * marchés attribués à part (décision et communiqué d'un même marché sur une ligne), titres
 * courts, nom du classeur masqué en production. Choix des avis, ordre, plafond de 15,
 * statuts, liens personnels et appels IA inchangés.
 * Tests sans envoi ni écriture : eeTesterRenduEmailSansEnvoi(), eeTesterGabaritFileReelle().
 *
 * Nouveauté V7.8 (LOT ORDRE) : dans l'e-mail, les marchés ouverts passent d'abord, par
 * date limite croissante (à égalité, le meilleur score), puis les marchés attribués, par
 * score. Avant, seuls les avis à 3 jours ou moins passaient devant : un marché proche de
 * son échéance pouvait être reporté. Plafond et présentation inchangés.
 * Voir eeComparerDossiers(). Test sans envoi ni écriture : eeTesterOrdreEmail().
 *
 * Nouveauté V7.7 (LOT DATES) : une Date_Limite publiée sans heure reste valable
 * jusqu'à 23:59 le jour de l'échéance (avis non marqué EXPIRÉ le matin même, aucun
 * badge FORCLOS). L'heure n'est ni écrite dans la feuille ni affichée au client.
 * Voir eeEcheance(). Test sans risque (dans Validation.gs) : val2TesterDateSansHeure().
 *
 * Nouveauté V7.6 (LOT S1a) : tout texte venu de l'extérieur (titre, maître d'ouvrage,
 * procédure, motif et résumé de l'IA, nom du client, adresse de réponse, nom du
 * fichier) est ÉCHAPPÉ avant d'entrer dans le HTML de l'e-mail. Les liens « Consulter
 * l'avis » et « Télécharger le DAO » ne sont affichés que s'ils commencent par
 * http:// ou https:// et ne contiennent ni espace, ni guillemet, ni chevron.
 * La mise en page est inchangée. Les cartes et le corps du message sont construits
 * par eeConstruireCarteDossier() et eeConstruireCorpsEmail() (testables sans envoi) :
 * test sans risque : eeTesterRenduEmailSansEnvoi().
 *
 * Nouveauté V7.5 (LOT 6b) : le verrou passe par Verrou.gs (attente 2 minutes puis
 * abandon avec alerte e-mail ; sans blocage quand la routine du matin, qui tient
 * déjà le verrou, appelle cet envoi).
 *
 * Nouveauté V7.4 (LOT 5) : la clé Gemini du résumé IA (Job C) est lue via
 * iagLireClesGemini() (coffre en priorité) et non plus directement en H1.
 *
 * Rappel V7.3 (LOT 1 — envoi sécurisé) :
 * - Statuts ENVOYÉ / REPORTÉ / EXPIRÉ écrits immédiatement après chaque e-mail.
 * - E-mail non parti : signalé à l'administrateur, alerte conservée en attente.
 * - Verrou anti-envois simultanés + contrôle des en-têtes de ALERTES_A_ENVOYER.
 * - Mode simulation : eeTesterEnvoiSecurise() (aucun e-mail, aucune écriture).
 *
 * Rappel V7.1 :
 * - Détection automatique de l'environnement (TEST ou PRODUCTION) à partir
 *   du nom du classeur Google Sheets. Si le nom contient un mot-clé de test
 *   (test, copie, sauvegarde, backup, dev, draft, sandbox, essai, tmp, temp),
 *   le sujet du mail est préfixé "[TEST]" et un bandeau orange vif est
 *   inséré en tête du corps.
 * - Le nom exact du fichier source figure en pied de tous les mails,
 *   quelle que soit la version (test ou production).
 *
 * Rappel V7.0 :
 * - Intégration du JOB C (résumé d'accroche par client via iagJobC_ResumeClient).
 *   Si le module IA_Gemini est absent ou si la génération échoue, l'email part
 *   normalement sans la phrase d'accroche. Aucun blocage.
 *
 * Rappel V6.2 : parseDateCameroun n'est plus définie ici (elle vit dans le
 * Script 1). Ne pas la redéfinir sous peine d'écrasement silencieux.
 * ============================================================================
 */

const EE_PLAFOND_DOSSIERS_PAR_EMAIL = 15;

/** LOT S1a — Échappe un texte pour le HTML (s'appuie sur SecuriteDonnees.gs, même règle en secours). */
function eeEchapper(texte) {
  if (typeof secEchapperHtml === "function") return secEchapperHtml(texte);
  return String(texte === null || texte === undefined ? "" : texte)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** LOT S1a — Lien sûr pour un attribut href (échappé), ou "" s'il n'est pas http(s) propre. */
function eeLienSur(url) {
  if (typeof secLienSur === "function") return secLienSur(url);
  const u = String(url === null || url === undefined ? "" : url).trim();
  if (!/^https?:\/\/[^\s"'<>`\\]+$/i.test(u)) return "";
  return eeEchapper(u);
}

// Mots-clés qui, dans le nom du classeur, signalent un environnement de test.
const EE_MOTIFS_TEST = [
  "test", "copie", "copy", "sauvegarde", "backup",
  "dev", "draft", "sandbox", "essai", "tmp", "temp"
];

/**
 * Détecte l'environnement d'exécution à partir du nom du classeur.
 * @return {Object} { nomFichier, estTest, libelle, couleurBandeau }
 */
function eeDetecterEnvironnement() {
  let nomFichier = "";
  try {
    nomFichier = SpreadsheetApp.getActiveSpreadsheet().getName() || "";
  } catch (e) {
    nomFichier = "(nom du classeur inaccessible)";
  }

  const nomLower = nomFichier.toLowerCase();
  let estTest = false;
  for (let i = 0; i < EE_MOTIFS_TEST.length; i++) {
    if (nomLower.includes(EE_MOTIFS_TEST[i])) {
      estTest = true;
      break;
    }
  }

  return {
    nomFichier: nomFichier,
    estTest: estTest,
    libelle: estTest ? "TEST" : "PRODUCTION",
    // Couleurs du bandeau d'avertissement
    couleurFond: estTest ? "#fef3c7" : "",
    couleurBordure: estTest ? "#f59e0b" : "",
    couleurTexte: estTest ? "#92400e" : ""
  };
}

/**
 * Construit le bandeau d'avertissement (vide en production).
 */
function eeConstruireBandeauEnv(env) {
  if (!env.estTest) return "";
  return `
    <div style="background-color: ${env.couleurFond}; border: 2px solid ${env.couleurBordure};
                color: ${env.couleurTexte}; padding: 12px 14px; margin-bottom: 16px;
                border-radius: 6px; font-family: Arial, sans-serif;">
      <div style="font-size: 14px; font-weight: bold; margin-bottom: 4px;">
        ⚠️ ENVIRONNEMENT DE TEST
      </div>
      <div style="font-size: 12px;">
        Ce message provient d'une copie ou d'un environnement de test et
        <strong>ne doit pas être pris comme une alerte de production</strong>.<br>
        Fichier source : <code style="background: rgba(0,0,0,0.06); padding: 1px 4px; border-radius: 3px;">${eeEchapper(env.nomFichier)}</code>
      </div>
    </div>`;
}

/** V8.0 — Paragraphe et ligne d'aide : styles en ligne, seuls compris par toutes les messageries. */
const EE_POLICE = "font-family:Arial,Helvetica,sans-serif;";
const EE_VERT = "#00695c";
const EE_NOM_EXPEDITEUR = "Market Advisor CM";
const EE_NB_CARTES = 3;
const EE_MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const EE_JOURS_SEMAINE = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

/**
 * V8.0 — Jour (AAAA-MM-JJ, heure de Douala) où l'e-mail prévient du changement de présentation et
 * d'expéditeur. Vide : aucun message. À remplir à la mise en production avec la date du premier envoi.
 */
const EE_DATE_ANNONCE = "2027-01-01";

function eeParagraphe(html) {
  return `<p style="${EE_POLICE}font-size:16px;line-height:1.55;color:#0f172a;margin:0 0 16px">${html}</p>`;
}

function eePetitTexte(html) {
  return `<p style="${EE_POLICE}font-size:14px;line-height:1.5;color:#475569;margin:0 0 16px">${html}</p>`;
}

function eeIntertitre(texte) {
  return `<h3 style="${EE_POLICE}font-size:18px;line-height:1.3;color:#0f172a;margin:26px 0 10px">${eeEchapper(texte)}</h3>`;
}

/** Bouton pleine largeur. href doit déjà être sûr et échappé. */
function eeBouton(libelle, href) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px"><tr><td bgcolor="${EE_VERT}" style="background:${EE_VERT};border-radius:8px;text-align:center"><a href="${href}" style="${EE_POLICE}display:block;color:#ffffff;text-decoration:none;font-size:17px;font-weight:bold;padding:14px 18px">${eeEchapper(libelle)}</a></td></tr></table>`;
}

/** « 1 marché ouvert », « 9 marchés ouverts ». */
function eePluriel(n, singulier, pluriel) {
  return n + " " + (n > 1 ? pluriel : singulier);
}

/** Adresse publique de la plateforme (réglage de SaaS_02_Auth.gs), déjà échappée. */
function eeAdressePlateforme() {
  let base = "";
  try { if (typeof saasLienUrlBase === "function") base = saasLienUrlBase(); } catch (e) {}
  return eeLienSur(base) || "https://market-advisor.ai.studio";
}

// ---------------------------------------------------------------------------
// V8.0 — TITRES, ACHETEURS, RÉGIONS (mêmes règles que src/utils/accueilAvis.ts)
// ---------------------------------------------------------------------------

const EE_TITRE_LONGUEUR_MAX = 110;
const EE_TITRE_ORPHELINS = /(?:\s+(?:dans|en|et|de|du|des|les?|la|l|d|à|au|aux|pour|sur|par|the|of|to|in|for|and))+$/i;
const EE_REGIONS = ["Adamaoua", "Centre", "Est", "Extrême-Nord", "Littoral", "Nord", "Nord-Ouest", "Ouest", "Sud", "Sud-Ouest"];
const EE_AUTORITES = {
  MINTP: "Ministère des Travaux publics", MINSANTE: "Ministère de la Santé publique", MINFI: "Ministère des Finances",
  MINDDEVEL: "Ministère de la Décentralisation et du Développement local", MINHDU: "Ministère de l'Habitat et du Développement urbain",
  MINFOF: "Ministère des Forêts et de la Faune", MINCOMMERCE: "Ministère du Commerce"
};
const EE_ACCENTS = [
  ["rehabilitation", "réhabilitation"], ["amenagement", "aménagement"], ["equipement", "équipement"], ["controle", "contrôle"],
  ["etude", "étude"], ["execution", "exécution"], ["realisation", "réalisation"], ["batiment", "bâtiment"], ["region", "région"],
  ["ministere", "ministère"], ["societe", "société"], ["reseau", "réseau"], ["developpement", "développement"], ["numerique", "numérique"],
  ["geotechnique", "géotechnique"], ["chaussee", "chaussée"], ["troncon", "tronçon"], ["metier", "métier"], ["mobilite", "mobilité"],
  ["maitrise", "maîtrise"], ["education", "éducation"], ["ecosysteme", "écosystème"], ["electrification", "électrification"],
  ["departement", "département"], ["foret", "forêt"], ["generale", "générale"], ["materiel", "matériel"], ["vehicule", "véhicule"]
].map(function (p) { return [new RegExp("(^|[^a-zà-ÿ])" + p[0] + "(?=[sx]?(?:[^a-zà-ÿ]|$))", "g"), "$1" + p[1]]; });

/** Minuscules, sans accents, espaces simples : sert seulement à comparer deux textes. */
function eeNormaliser(texte) {
  return String(texte || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’`]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
}

function eeRegionLisible(region) {
  const r = eeNormaliser(region);
  return EE_REGIONS.filter(function (x) { return eeNormaliser(x) === r; })[0] || "";
}

function eeAutoriteLisible(autorite) {
  const a = String(autorite || "").replace(/\s+/g, " ").trim();
  return EE_AUTORITES[a] || a.replace(/\(([a-z]{2,8})\)$/, function (m, x) { return "(" + x.toUpperCase() + ")"; });
}

/** Remet en minuscules un titre écrit en capitales, en gardant sigles, codes et noms de lieux. */
function eeSansCapitales(t) {
  const lettres = t.replace(/[^A-Za-zÀ-ÿ]/g, "");
  const capitales = lettres.replace(/[^A-ZÀ-ÖØ-Þ]/g, "");
  if (!lettres || capitales.length / lettres.length < 0.6) return t;
  const sigles = {};
  for (const m of t.matchAll(/\(([A-ZÀ-Þ][A-ZÀ-Þ0-9-]{1,11})\)/g)) sigles[m[1]] = true;
  const lieu = /((?:communes?|villes?|départements?|régions?|arrondissements?|localités?|quartier|lieu-dit)\s+(?:de\s+la\s+|de\s+l['’]\s*|de\s+|du\s+|d['’]\s*)?)([a-zà-ÿ][a-zà-ÿ-]+)/g;
  let s = t.toLowerCase();
  EE_ACCENTS.forEach(function (a) { s = s.replace(a[0], a[1]); });
  s = s.replace(/(^|\s)a(?=\s+(?:la|l['’]|usage|bons)(?:[^a-zà-ÿ]|$))/g, "$1à").replace(lieu, function (m, avant, nom) {
    return avant + nom.split("-").map(function (x) { return x.charAt(0).toUpperCase() + x.slice(1); }).join("-");
  });
  s = s.replace(/[a-zà-ÿ]*\d[a-zà-ÿ0-9]*/g, function (m) { return m.toUpperCase(); });
  Object.keys(sigles).forEach(function (g) {
    s = s.replace(new RegExp("(^|[^a-zà-ÿ])" + g.toLowerCase() + "(?![a-zà-ÿ])", "g"), "$1" + g);
  });
  return s.replace(/\bcameroun\b/g, "Cameroun");
}

/**
 * Deux cas que la règle du site ne traite pas : avis anglais avec « CONTRACT TITLE: », et décision ou
 * communiqué d'attribution (l'objet vient après « relatif à », sinon après « pour »).
 */
function eeObjetDuTitre(t) {
  const contrat = t.match(/\bCONTRACT TITLE\s*:\s*(.{15,})$/i);
  if (contrat) return contrat[1];
  if (!/^(?:d[ée]cision|communiqu[ée]|publication des r[ée]sultats|avis d['’]attribution)(?![a-zà-ÿ])/i.test(t)) return t;
  const objet = t.match(/\srelati(?:f|ve)s?\s+(?:à|a|au|aux)\s+(.{15,})$/i) || t.match(/\spour\s+(.{15,})$/i);
  return objet ? objet[1].replace(/^l['’]\s*(?=avis\b|appel\b)/i, "") : t;
}

/** Titre court : retire l'en-tête administratif, les mentions de fin et les capitales. */
function eeTitreCourt(titreOfficiel) {
  const origine = String(titreOfficiel || "").replace(/\s+/g, " ").trim();
  // La base coupe les titres à 250 caractères, parfois en plein mot : ce dernier mot est retiré plus bas
  const coupeSource = String(titreOfficiel || "").length >= 250;
  let t = eeObjetDuTitre(origine
    .split(/\s*(?:-{4,}|MO\/AC\s*:|\bFINANCEMENT\s*:|\bType\s*:\s*Ap)/)[0]
    .replace(/^\p{Lu}[\p{L}' -]{2,25} – (?=\p{Lu}[^–]* – )/u, "")
    .trim());
  if (/^(?:dossier\b|avis\b|appel\b|open\b|internal\b|sélection\b|consultation\b|demande de cotation\b|n\s*[°o0]\s*[\dA-Z])/i.test(t)) {
    const objet = t.match(/(?:^|[\s,\d_])(?:pour|relati(?:f|ve)s?\s+(?:à|a|au|aux)|portant(?:\s+sur)?|en vue d(?:e|u|es)|for)\s+(?=\S)/i);
    if (objet && objet.index !== undefined) {
      const reste = t.slice(objet.index + objet[0].length).trim();
      if (reste.length >= 15) t = reste;
    }
  }
  if (coupeSource && origine.slice(-t.length) === t) {
    const entier = t.replace(/[\s,;:.–-]*\S+$/, "").replace(EE_TITRE_ORPHELINS, "");
    t = entier.length >= 20 ? entier + "…" : origine;   // trop peu de mots utiles : titre officiel
  }
  t = eeSansCapitales(t)
    .replace(/^[\s,;:.–-]+/, "")
    .replace(/(?:\s*,)+/g, ",")
    .replace(/^(?:l['’]\s*(?:ex[ée]cution|r[ée]alisation)|la\s+r[ée]alisation)\s+(?:des|de)\s+(?=travaux|études|etudes)/i, "")
    .replace(/^(?:les?|la|the)\s+|^l['’]\s*/i, "")
    .replace(/[\s,;:.–-]+$/, "")
    .trim();
  if (t.length < 12) t = origine;
  const sansOrphelin = t.replace(EE_TITRE_ORPHELINS, "");
  if (sansOrphelin !== t) t = sansOrphelin + "…";
  if (t.length > EE_TITRE_LONGUEUR_MAX) {
    const coupe = t.slice(0, EE_TITRE_LONGUEUR_MAX);
    t = coupe.slice(0, Math.max(coupe.lastIndexOf(" "), 60)).replace(/[\s,;:.–-]+$/, "").replace(EE_TITRE_ORPHELINS, "") + "…";
  }
  t = t.replace(/[\s,;:.–-]+…$/, "…");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** « 85 000 000 FCFA », ou "" si le montant n'est pas publié. */
function eeMontantLisible(montant) {
  if (typeof montant === "number") return montant > 0 ? String(Math.round(montant)).replace(/\B(?=(\d{3})+$)/g, "\u00A0") + "\u00A0FCFA" : "";
  const m = String(montant || "").trim();
  return /\d/.test(m) ? m.replace(/\s+/g, "\u00A0") : "";   // espaces insécables : jamais coupé en fin de ligne
}

/**
 * V8.0 — Date limite prête à afficher. Une date sans heure n'affiche jamais d'heure (règle V7.7).
 * @return {{courte:string, longue:string, dans:string, jours:number, estimee:boolean}|null}
 */
function eeDateLisible(dateLimite, maintenant) {
  const d = eeEcheance(dateLimite);
  if (!d) return null;
  const ref = maintenant || new Date();
  const jours = Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) -
                            Date.UTC(ref.getFullYear(), ref.getMonth(), ref.getDate())) / 86400000);
  const avecHeure = !(d.getHours() === 23 && d.getMinutes() === 59) && !(d.getHours() === 0 && d.getMinutes() === 0);
  const courte = (d.getDate() === 1 ? "1er" : d.getDate()) + " " + EE_MOIS[d.getMonth()] + (jours > 180 ? " " + d.getFullYear() : "");
  const heure = avecHeure ? " à " + d.getHours() + " h" + (d.getMinutes() ? " " + ("0" + d.getMinutes()).slice(-2) : "") : "";
  return {
    courte: courte,
    longue: EE_JOURS_SEMAINE[d.getDay()] + " " + courte + heure,
    dans: jours <= 0 ? "aujourd'hui" : (jours === 1 ? "demain" : "dans " + jours + " jours"),
    jours: jours,
    estimee: /~|estim/i.test(String(dateLimite))
  };
}

/** Acheteur, avec la région quand elle est connue et pas déjà dans le nom. */
function eeAcheteurLisible(ao) {
  const nom = eeAutoriteLisible(ao.maitreOuvrage) || "Acheteur non précisé";
  const region = eeRegionLisible(ao.region);
  return region && eeNormaliser(nom).indexOf(eeNormaliser(region)) === -1 ? nom + ", " + region : nom;
}

function eeNoteLisible(score) {
  return (Number(score) || 0).toFixed(1).replace(".", ",") + " sur 5";
}

// ---------------------------------------------------------------------------
// V8.0 — BLOCS DE L'E-MAIL
// ---------------------------------------------------------------------------

/**
 * Carte détaillée d'un marché ouvert. Tout texte externe est échappé ; un lien n'est affiché que s'il est sûr.
 * @param {Object} d { score, idAO, motif, details: { ... } }
 */
function eeConstruireCarteDossier(d, maintenant) {
  const ao = d.details || {};
  const date = eeDateLisible(ao.dateLimite, maintenant);
  const montant = eeMontantLisible(ao.montant);
  const lienDetail = eeLienSur(ao.lienDetail);
  const lienDAO = eeLienSur(ao.lienDAO);

  let echeance = "Date limite non précisée";
  if (date && date.estimee) echeance = "Date limite estimée : " + date.courte + ", à vérifier dans le dossier";
  else if (date) echeance = "À rendre " + (date.jours <= 0 ? "aujourd'hui, " + date.longue : "le " + date.longue + ", " + date.dans);
  const couleur = date && date.jours <= 7 ? "#b3261e" : "#0f172a";

  const boutonDetail = lienDetail
    ? `<a href="${lienDetail}" style="display:inline-block;background:#e6f4f1;color:${EE_VERT};font-size:16px;font-weight:bold;text-decoration:none;padding:12px 16px;border-radius:8px;margin:0 8px 8px 0">Lire l'avis</a>` : "";
  const boutonDAO = lienDAO
    ? `<a href="${lienDAO}" style="display:inline-block;color:${EE_VERT};font-size:16px;font-weight:bold;text-decoration:underline;padding:12px 4px">Télécharger le DAO</a>` : "";

  return `
<div style="${EE_POLICE}border:1px solid #cbd5e1;border-radius:10px;padding:16px;margin:0 0 14px;background:#ffffff">
<div style="font-size:15px;line-height:1.4;font-weight:bold;color:${couleur};margin-bottom:6px">${eeEchapper(echeance)}</div>
<div style="font-size:17px;line-height:1.35;font-weight:bold;color:#0f172a;margin-bottom:8px">${eeEchapper(eeTitreCourt(ao.titre) || "Avis de marché public")}</div>
<div style="font-size:15px;line-height:1.5;color:#334155">${eeEchapper(eeAcheteurLisible(ao))}<br>${montant ? "Montant : <b>" + eeEchapper(montant) + "</b>" : "Montant non publié"}<br>Pertinence : <b>${eeNoteLisible(d.score)}</b>. ${eeEchapper(d.motif || "Sélectionné pour vos compétences.")}</div>
<div style="margin-top:12px">${boutonDetail}${boutonDAO}</div>
</div>`;
}

/** Ligne courte : titre (lien si l'adresse est sûre), puis un détail déjà échappé. */
function eeConstruireLigne(titre, url, detailHtml) {
  const lien = eeLienSur(url);
  const style = "display:block;font-size:16px;line-height:1.35;font-weight:bold;text-decoration:none;color:";
  const tete = lien ? `<a href="${lien}" style="${style}${EE_VERT}">${eeEchapper(titre)}</a>` : `<span style="${style}#0f172a">${eeEchapper(titre)}</span>`;
  return `<div style="${EE_POLICE}border-top:1px solid #e2e8f0;padding:13px 0">${tete}<div style="font-size:14px;line-height:1.5;color:#475569;margin-top:3px">${detailHtml}</div></div>`;
}

function eeConstruireLigneOuverte(d, maintenant) {
  const ao = d.details || {};
  const date = eeDateLisible(ao.dateLimite, maintenant);
  const quand = !date ? "Date non précisée" : (date.estimee ? "vers le " + date.courte : date.courte);
  const suite = [eeAcheteurLisible(ao), eeMontantLisible(ao.montant), eeNoteLisible(d.score)].filter(String).map(eeEchapper);
  return eeConstruireLigne(eeTitreCourt(ao.titre) || "Avis de marché public", ao.lienDetail,
    `<b style="color:#0f172a">${eeEchapper(quand)}</b> · ${suite.join(" · ")}`);
}

/** « DECISION », « COMMUNIQUE » ou "" d'après l'adresse de l'avis ARMP. */
function eeTypeAttribution(d) {
  const u = String((d.details || {}).lienDetail || "");
  return /type_publication=DEC-ATTR\b/i.test(u) ? "DECISION" : (/type_publication=COMM\b/i.test(u) ? "COMMUNIQUE" : "");
}

/**
 * Regroupe, à l'affichage seulement, la décision et le communiqué d'un même marché : même titre, même
 * acheteur, et une seule publication de chaque type. Tout le reste garde sa propre ligne.
 * @return {Array<Array<Object>>} groupes de 1 ou 2 dossiers, décision en tête
 */
function eeRegrouperAttributions(dossiers) {
  const groupes = [];
  dossiers.forEach(function (d) {
    const ao = d.details || {};
    const type = eeTypeAttribution(d);
    const cle = eeNormaliser(eeTitreCourt(ao.titre)).replace(/^(?:realisation|execution) (?:des|de|du) /, "") + "|" + eeNormaliser(ao.maitreOuvrage);
    const jumeau = type && ao.titre && ao.maitreOuvrage ? groupes.filter(function (g) {
      return g.cle === cle && g.dossiers.length === 1 && g.type && g.type !== type;
    })[0] : null;
    if (!jumeau) { groupes.push({ cle: cle, type: type, dossiers: [d] }); return; }
    if (type === "DECISION") jumeau.dossiers.unshift(d); else jumeau.dossiers.push(d);
  });
  return groupes.map(function (g) { return g.dossiers; });
}

function eeConstruireLigneAttribuee(groupe) {
  const premier = groupe[0].details || {};
  // Le montant de la décision passe avant celui du communiqué ; le titre le moins abîmé est gardé.
  const montant = groupe.map(function (d) { return eeMontantLisible((d.details || {}).montant); }).filter(String)[0] || "";
  const capitales = function (t) { return t.replace(/[^A-ZÀ-Þ]/g, "").length; };
  const titre = groupe.map(function (d) { return eeTitreCourt((d.details || {}).titre); })
    .sort(function (a, b) { return capitales(b) - capitales(a); })[0] || "Marché attribué";
  let detail = [eeAcheteurLisible(premier), montant].filter(String).map(eeEchapper).join(" · ");
  if (groupe.length === 2) {
    const liens = [["la décision", groupe[0]], ["le communiqué", groupe[1]]].map(function (x) {
      const u = eeLienSur((x[1].details || {}).lienDetail);
      return u ? `<a href="${u}" style="color:${EE_VERT};font-weight:bold;text-decoration:underline">Lire ${x[0]}</a>` : "";
    }).filter(String);
    detail += "<br>" + liens.join(" · ");
  }
  return eeConstruireLigne(titre, groupe.length === 2 ? "" : premier.lienDetail, detail);
}

/**
 * V8.0 — Renvoi vers la plateforme, selon le lecteur.
 *  · PERSONNEL : lien à usage unique (e-mail adressé à une seule personne ayant un compte) ;
 *  · DEMANDE   : pas de compte, réponse déjà rédigée pour demander un accès à l'espace de l'entreprise ;
 *  · SIMPLE    : adresse du site (administrateur, liens désactivés ou lien personnel indisponible).
 */
function eeConstruireBlocAcces(mode, lien, clientNom, emailReplyTo) {
  const url = lien && lien.url ? eeLienSur(lien.url) : "";
  if (mode === "PERSONNEL" && url) {
    return eeBouton("Ouvrir mon espace", url) +
      eePetitTexte("Lien personnel : une seule utilisation, valable 7 jours. Ne transférez pas cet e-mail.");
  }
  const href = eeLienReponse(emailReplyTo, "Demande d'accès à Market Advisor CM",
    "Bonjour,\n\nJe reçois la veille pour " + clientNom + " et je souhaite un accès à son espace sur la plateforme.\n\nMon nom :\nMa fonction :\n\nMerci.");
  if (mode === "DEMANDE" && href) {
    return eeBouton("Demander mon accès", href) +
      eePetitTexte("Ce bouton ouvre un e-mail déjà rédigé. Il vous reste à l'envoyer.");
  }
  return eeBouton("Ouvrir la plateforme", eeAdressePlateforme());
}

/** Mode d'accès correspondant à un e-mail du plan (eeConstruirePlanEnvoi). */
function eeModeAcces(envoi) {
  if (envoi.avecLien) return "PERSONNEL";
  return envoi.type === "GROUPÉ SANS LIEN" ? "DEMANDE" : "SIMPLE";
}

/** Réponse déjà rédigée (mailto), échappée pour un attribut href ; "" si l'adresse n'est pas valide. */
function eeLienReponse(adresse, sujet, corps) {
  const a = String(adresse || "").trim();
  if (!/^[^\s@"'<>?&]+@[^\s@"'<>?&]+\.[^\s@"'<>?&]+$/.test(a)) return "";
  return eeEchapper("mailto:" + a + "?subject=" + encodeURIComponent(sujet) + "&body=" + encodeURIComponent(corps));
}

/** Pied de page commun. complementHtml est déjà échappé. */
function eeConstruirePied(raison, complementHtml) {
  const base = eeAdressePlateforme();
  return `
<div style="${EE_POLICE}background:#f1f5f9;padding:16px 20px;font-size:13px;line-height:1.5;color:#475569">
${eeEchapper(raison)}<br>
Une question ? Répondez à cet e-mail.<br>
<a href="${base}" style="color:${EE_VERT};font-weight:bold;text-decoration:underline">${base.replace(/^https?:\/\//, "")}</a>${complementHtml || ""}
</div>`;
}

/** Pied de l'alerte du matin. Le nom du classeur n'apparaît plus qu'en environnement de test. */
function eeConstruirePiedEnv(env) {
  return eeConstruirePied("Vous recevez cette alerte parce que votre entreprise est abonnée à la veille des marchés publics.",
    env.estTest ? "<br>Source : " + eeEchapper(env.nomFichier) + " (" + eeEchapper(env.libelle) + ")" : "");
}

/** Cadre commun à tous les e-mails clients : aperçu masqué, en-tête, contenu, pied. HTML déjà échappé, sauf l'aperçu. */
function eeConstruireCadre(apercu, contenuHtml, piedHtml) {
  return `
<div style="display:none;max-height:0;overflow:hidden">${eeEchapper(apercu)}</div>
<div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0">
<div style="${EE_POLICE}background:${EE_VERT};padding:16px 20px;font-size:19px;font-weight:bold;color:#ffffff">Market Advisor <span style="background:#ffffff;color:${EE_VERT};font-size:13px;padding:2px 6px;border-radius:4px">CM</span></div>
<div style="padding:24px 20px 10px">
${contenuHtml}
</div>
${piedHtml}
</div>`;
}

function eeTitrePrincipal(texte) {
  return `<h2 style="${EE_POLICE}font-size:23px;line-height:1.25;color:#0f172a;margin:0 0 14px">${eeEchapper(texte)}</h2>`;
}

/**
 * Compose un e-mail simple (demande pilote, essai, pièce à renouveler) : version HTML et version texte
 * à partir des mêmes blocs. Tout est échappé ici. Fonction pure : aucun envoi, aucune écriture.
 * Blocs : "paragraphe" | { petit } | { bouton, url } | { bouton, reponse } | { liste, points: [] }
 * @param {Object} p { sujet, apercu, titre, blocs, raison }
 * @return {{sujet:string, texte:string, html:string}}
 */
function eeComposerEmail(p) {
  const html = [eeTitrePrincipal(p.titre)], texte = [p.titre];
  p.blocs.filter(Boolean).forEach(function (b) {
    if (typeof b === "string") { html.push(eeParagraphe(eeEchapper(b))); texte.push(b); }
    else if (b.petit) { html.push(eePetitTexte(eeEchapper(b.petit))); if (!b.htmlSeulement) texte.push(b.petit); }
    else if (b.reponse) { html.push(eeBouton(b.bouton, b.reponse)); }
    else if (b.bouton) {
      const u = eeLienSur(b.url);
      if (u) { html.push(eeBouton(b.bouton, u)); texte.push(b.bouton + " : " + b.url); }
    } else if (b.liste) {
      html.push(eeParagraphe("<b>" + eeEchapper(b.liste) + "</b><br>" + b.points.map(function (x) { return "• " + eeEchapper(x); }).join("<br>")));
      texte.push(b.liste + "\n" + b.points.map(function (x) { return "- " + x; }).join("\n"));
    }
  });
  texte.push("L'équipe Market Advisor CM\n" + eeAdressePlateforme());
  return { sujet: p.sujet, texte: texte.join("\n\n"), html: eeConstruireCadre(p.apercu, html.join("\n").replace(/« /g, "«\u00A0").replace(/ »/g, "\u00A0»"), eeConstruirePied(p.raison)) };
}

/**
 * V8.0 — Prépare l'e-mail d'un client : objet et corps. Fonction pure : n'ouvre aucune feuille,
 * n'envoie rien, n'écrit rien. Les dossiers arrivent déjà triés (eeComparerDossiers) et plafonnés.
 * @param {Object} p { clientNom, dossiers, nbReportes, resumeIA, env, bandeauEnv, emailReplyTo, maintenant }
 * @return {{sujet:string, corps:function(string, Object):string, nbOuverts:number, nbAttribues:number}}
 */
function eePreparerEmail(p) {
  const maintenant = p.maintenant || new Date();
  const ouverts = p.dossiers.filter(function (d) { return !eeEstMarcheAttribue(d); });
  const attributions = eeRegrouperAttributions(p.dossiers.filter(eeEstMarcheAttribue));
  const nbO = ouverts.length, nbA = attributions.length;
  const texteO = eePluriel(nbO, "marché ouvert", "marchés ouverts");
  const texteA = eePluriel(nbA, "marché attribué", "marchés attribués");

  const premiere = nbO > 0 ? eeDateLisible((ouverts[0].details || {}).dateLimite, maintenant) : null;
  let sujet = nbO > 0 ? texteO : texteA + " : pistes de sous-traitance";
  if (premiere) {
    const quand = premiere.jours <= 1 && !premiere.estimee ? premiere.dans : (premiere.estimee ? "vers le " : "le ") + premiere.courte;
    sujet += (nbO > 1 ? ", le premier à rendre " : ", à rendre ") + quand;
  }
  if (p.env.estTest) sujet = "[TEST] " + sujet;

  const titre = nbO > 0 ? texteO + " pour vous" + (nbA > 0 ? ", " + texteA : "") : texteA + " pour vous";
  const accroche = nbO > 0 ? eeTitreCourt((ouverts[0].details || {}).titre) : "Des titulaires à contacter pour de la sous-traitance.";
  const dateJour = EE_JOURS_SEMAINE[maintenant.getDay()] + " " + (maintenant.getDate() === 1 ? "1er" : maintenant.getDate()) + " " + EE_MOIS[maintenant.getMonth()] + " " + maintenant.getFullYear();
  const jourIso = maintenant.getFullYear() + "-" + ("0" + (maintenant.getMonth() + 1)).slice(-2) + "-" + ("0" + maintenant.getDate()).slice(-2);

  let avis = "";
  if (nbO > 0) {
    avis += eeIntertitre("À rendre en premier") +
      ouverts.slice(0, EE_NB_CARTES).map(function (d) { return eeConstruireCarteDossier(d, maintenant); }).join("");
    const reste = ouverts.slice(EE_NB_CARTES);
    if (reste.length > 0) {
      avis += eeIntertitre(eePluriel(reste.length, "autre marché ouvert", "autres marchés ouverts")) +
        reste.map(function (d) { return eeConstruireLigneOuverte(d, maintenant); }).join("");
    }
  }
  if (nbA > 0) {
    avis += eeIntertitre(texteA) +
      eePetitTexte("Trop tard pour répondre, mais des pistes de sous-traitance auprès des titulaires.") +
      attributions.map(eeConstruireLigneAttribuee).join("");
  }
  if (p.nbReportes > 0) {
    avis += `<div style="border-top:1px solid #e2e8f0;padding-top:16px">` +
      eePetitTexte(p.nbReportes > 1 ? p.nbReportes + " autres avis suivront dans vos prochains e-mails." : "1 autre avis suivra dans votre prochain e-mail.") + `</div>`;
  }

  return {
    sujet: sujet,
    nbOuverts: nbO,
    nbAttribues: nbA,
    corps: function (mode, lien) {
      return eeConstruireCorpsEmail({
        clientNom: p.clientNom,
        titre: titre,
        accroche: accroche,
        dateJour: dateJour,
        annonce: EE_DATE_ANNONCE !== "" && EE_DATE_ANNONCE === jourIso,
        bandeauEnv: p.bandeauEnv,
        resumeIA: p.resumeIA,
        blocAcces: eeConstruireBlocAcces(mode, lien, p.clientNom, p.emailReplyTo),
        avisHtml: avis,
        env: p.env
      });
    }
  };
}

/** Corps complet. bandeauEnv, blocAcces et avisHtml sont du HTML déjà construit et déjà échappé. */
function eeConstruireCorpsEmail(p) {
  return eeConstruireCadre(p.accroche, [
    p.bandeauEnv || "",
    p.annonce ? eeParagraphe("Votre veille change de présentation et de nom d'expéditeur : elle arrive désormais de Market Advisor CM.") : "",
    eeTitrePrincipal(p.titre),
    eePetitTexte("Sélection du " + p.dateJour + " pour " + eeEchapper(p.clientNom)),
    p.resumeIA ? eeParagraphe(eeEchapper(p.resumeIA)) : "",
    p.blocAcces,
    p.avisHtml
  ].join("\n"), eeConstruirePiedEnv(p.env));
}

/**
 * Découpe une chaîne d'emails en liste d'adresses propres.
 */
function extraireAdressesEmails(chaineEmails) {
  if (!chaineEmails) return [];
  return chaineEmails.toString()
    .split(/[;,]/)
    .map(e => e.trim())
    .filter(e => e.length > 0 && e.includes("@"));
}

/**
 * LOT PIL6 — répartit les adresses d'un client en e-mails distincts.
 *  · Liens de connexion désactivés (SAAS_LIEN_ACTIF ≠ OUI) : un seul e-mail groupé, comme avant.
 *  · Sinon : un e-mail PAR personne ayant un compte CLIENT actif rattaché à ce client (avec son lien),
 *    un e-mail groupé SANS lien pour les adresses sans compte, un e-mail à part SANS lien pour les ADMIN.
 * Lecture seule : n'écrit rien, n'envoie rien, n'émet aucun lien.
 * @return {Array<{adresses:string[], avecLien:boolean, type:string}>}
 */
function eeConstruirePlanEnvoi(idClient, adresses) {
  const liste = adresses || [];
  if (liste.length === 0) return [];
  if (!eeLiensActifs()) return [{ adresses: liste, avecLien: false, type: "GROUPÉ (liens désactivés)" }];

  const individuels = [], sansCompte = [], admins = [], vus = {};
  liste.forEach(function (a) {
    const cle = String(a).trim().toLowerCase();
    if (!cle || vus[cle]) return;
    vus[cle] = true;
    let user = null;
    try { user = saasTrouverUtilisateurParEmail(a); } catch (e) { user = null; }
    if (user && String(user.role || "").toUpperCase() === "ADMIN") admins.push(a);
    else if (user && String(user.idClient) === String(idClient) && saasLienDestinataireEligible(user).ok) individuels.push(a);
    else sansCompte.push(a);
  });

  const plan = individuels.map(function (a) { return { adresses: [a], avecLien: true, type: "INDIVIDUEL AVEC LIEN" }; });
  if (sansCompte.length > 0) plan.push({ adresses: sansCompte, avecLien: false, type: "GROUPÉ SANS LIEN" });
  if (admins.length > 0) plan.push({ adresses: admins, avecLien: false, type: "ADMIN SANS LIEN" });
  return plan;
}

/**
 * TEST LOT PIL6 — lecture seule : aucun e-mail, aucune écriture, aucun lien émis, aucun appel IA.
 * À exécuter depuis EnvoiEmails.gs : eeTesterPlanEnvoi
 * Affiche, pour chaque client actif, les e-mails qui partiraient demain matin.
 */
function eeTesterPlanEnvoi() {
  Logger.log("=== TEST PIL6 : PLAN D'ENVOI PAR CLIENT (lecture seule) ===");
  const etat = eeEtatLiens();
  const feuille = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("CLIENTS");
  if (!feuille) { Logger.log("❌ Onglet CLIENTS introuvable."); return; }
  const data = feuille.getDataRange().getValues();
  const h = data[0].map(function (x) { return String(x).trim().toUpperCase(); });
  const iId = h.indexOf("ID_CLIENT"), iNom = h.indexOf("NOM_ENTREPRISE"), iMail = h.indexOf("EMAIL_DESTINATAIRE"), iActif = h.indexOf("ACTIF");
  if (iId < 0 || iMail < 0) { Logger.log("❌ Colonnes ID_Client / Email_Destinataire introuvables."); return; }
  let totalEmails = 0, anomalies = 0;
  for (let i = 1; i < data.length; i++) {
    if (iActif >= 0 && String(data[i][iActif]).trim().toUpperCase() !== "OUI") continue;
    const adresses = extraireAdressesEmails(data[i][iMail]);
    const plan = eeConstruirePlanEnvoi(String(data[i][iId]).trim(), adresses);
    Logger.log("• " + data[i][iNom] + " (" + data[i][iId] + ") : " + adresses.length + " adresse(s) → " + plan.length + " e-mail(s)");
    plan.forEach(function (p) { Logger.log("    - " + p.type + " : " + p.adresses.join(", ")); });
    totalEmails += plan.length;
    const nbLiens = plan.filter(function (p) { return p.avecLien; }).length;
    if (etat.interrupteur === "OUI" && etat.onglet && nbLiens === 0) { anomalies++; Logger.log("    ⚠️ Aucun destinataire de ce client n'aura de lien."); }
    plan.forEach(function (p) { if (p.avecLien && p.adresses.length !== 1) { anomalies++; Logger.log("    ❌ Un lien serait placé dans un e-mail à plusieurs adresses."); } });
  }
  Logger.log("Total : " + totalEmails + " e-mail(s) par jour pour l'ensemble des clients actifs | quota Gmail restant : " + MailApp.getRemainingDailyQuota());
  Logger.log(anomalies === 0 ? "✅ Plan cohérent." : "⚠️ " + anomalies + " anomalie(s) à examiner avant mise en service.");
}

/**
 * V7.7 — instant réel d'une échéance. Une date sans heure (ou une cellule Date à
 * minuit) vaut 23:59:59 le même jour. Renvoie null si la date est illisible.
 */
function eeEcheance(dateLimite) {
  if (dateLimite instanceof Date) {
    if (isNaN(dateLimite.getTime())) return null;
    if (dateLimite.getHours() !== 0 || dateLimite.getMinutes() !== 0) return dateLimite;
    return new Date(dateLimite.getFullYear(), dateLimite.getMonth(), dateLimite.getDate(), 23, 59, 59);
  }
  const s = String(dateLimite || "").replace(/^['~]+/, "").trim();
  const d = parseDateCameroun(s);
  if (!d) return null;
  if (/^(\d{2}[-\/]\d{2}[-\/]\d{4}|\d{4}-\d{2}-\d{2})$/.test(s)) d.setHours(23, 59, 59, 0);
  return d;
}

function verifierSiAvisExpire(dateLimiteStr) {
  if (!dateLimiteStr) return false;
  const str = dateLimiteStr.toString().trim();
  if (str.includes("N/A") || str.includes("attribué")) return false;

  if (str.includes("~")) {
    const extrait = /^['~]*([0-9]{2}-[0-9]{2}-[0-9]{4})/.exec(str.replace(/^['~]/, ""));
    if (extrait) {
      const d = parseDateCameroun(extrait[1] + " 23:59");
      return d ? d.getTime() < new Date().getTime() : false;
    }
    return false;
  }

  const d = eeEcheance(dateLimiteStr);
  if (!d) return false;
  return d.getTime() < new Date().getTime();
}

function calculerJoursRestants(dateLimiteStr) {
  const d = eeEcheance(dateLimiteStr);
  if (!d) return null;
  const diffMs = d.getTime() - new Date().getTime();
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

function genererBadgeEcheance(dateLimiteStr) {
  if (!dateLimiteStr || dateLimiteStr.includes("N/A")) return "";
  const jours = calculerJoursRestants(dateLimiteStr);
  if (jours === null) return "";
  if (jours <= 0) {
    return ` <span style="background-color: #fecaca; color: #991b1b; font-size: 11px; font-weight: bold; padding: 2px 6px; border-radius: 4px;">FORCLOS</span>`;
  }
  if (jours <= 3) {
    return ` <span style="background-color: #fee2e2; color: #b91c1c; font-size: 11px; font-weight: bold; padding: 2px 6px; border-radius: 4px;">Urgent J-${jours}</span>`;
  }
  if (jours <= 7) {
    return ` <span style="background-color: #fef3c7; color: #92400e; font-size: 11px; font-weight: bold; padding: 2px 6px; border-radius: 4px;">J-${jours}</span>`;
  }
  return "";
}

/** V7.8 : vrai si le marché est déjà attribué (type de publication, ou date limite « N/A (Marché attribué) »). */
function eeEstMarcheAttribue(dossier) {
  const details = dossier.details || {};
  return String(details.typePublication || "").trim() === "Attribution" ||
         String(details.dateLimite || "").toLowerCase().indexOf("attribu") !== -1;
}

/**
 * V7.8 : ordre des avis dans l'e-mail. Marchés ouverts d'abord, date limite la plus proche
 * en tête (sans date lisible : après les autres ouverts), puis marchés attribués ; à
 * égalité, le meilleur score.
 */
function eeComparerDossiers(a, b) {
  const attA = eeEstMarcheAttribue(a) ? 1 : 0;
  const attB = eeEstMarcheAttribue(b) ? 1 : 0;
  if (attA !== attB) return attA - attB;
  if (attA === 0) {
    const jA = a.joursRestants === null ? 9999 : a.joursRestants;
    const jB = b.joursRestants === null ? 9999 : b.joursRestants;
    if (jA !== jB) return jA - jB;
  }
  return b.score - a.score;
}

/**
 * Charge la carte ID_Client -> Prompt_Metier_IA depuis la feuille CLIENTS.
 */
function eeChargerPromptsMetier(ss) {
  const map = new Map();
  const feuille = ss.getSheetByName("CLIENTS");
  if (!feuille) return map;

  const data = feuille.getDataRange().getValues();
  if (data.length <= 1) return map;

  const h = data[0].map(v => v.toString().trim().toUpperCase());
  const idxId = h.indexOf("ID_CLIENT");
  const idxPrompt = h.indexOf("PROMPT_METIER_IA");
  if (idxId === -1) return map;

  for (let i = 1; i < data.length; i++) {
    const id = (data[i][idxId] || "").toString().trim();
    if (!id) continue;
    const prompt = (idxPrompt !== -1 && data[i][idxPrompt]) ? data[i][idxPrompt].toString().trim() : "";
    map.set(id, { promptMetier: prompt });
  }
  return map;
}

// ============================================================================
// V7.3 — ENVOI SÉCURISÉ (LOT 1)
// ============================================================================
// 1. Les statuts (ENVOYÉ / REPORTÉ / EXPIRÉ) sont écrits dans la feuille
//    IMMÉDIATEMENT après chaque e-mail, et plus à la toute fin : une coupure
//    en cours de route ne provoque plus de renvoi en double.
// 2. Un e-mail qui n'a pas pu partir est signalé (session en AVERTISSEMENT +
//    alerte à l'administrateur). L'alerte reste EN_ATTENTE pour le lendemain.
// 3. Un verrou empêche deux envois de tourner en même temps
//    (ex. clic manuel pendant le déclencheur).
// Aucune ligne n'est jamais supprimée. Le schéma de la feuille est inchangé.
// ============================================================================

const EE_COL_STATUT = 8;   // colonne H : Statut_Envoi
const EE_COL_DATE_ENVOI = 9; // colonne I : Date_Envoi

/**
 * Vérifie que les colonnes de ALERTES_A_ENVOYER n'ont pas bougé.
 * Le code lit des positions fixes : si quelqu'un déplace une colonne,
 * on préfère s'arrêter plutôt que d'écrire au mauvais endroit.
 */
function eeEnteteAlertesConforme(feuille) {
  const h = feuille.getRange(1, 1, 1, 13).getValues()[0]
    .map(function (v) { return String(v || "").trim().toUpperCase(); });
  return h[1] === "ID_AO" && h[3] === "ID_CLIENT" &&
         h[7] === "STATUT_ENVOI" && h[8] === "DATE_ENVOI";
}

/**
 * Écrit tout de suite le statut d'un groupe de lignes, puis force
 * l'enregistrement dans la feuille (flush).
 */
function eeEcrireStatutsLignes(feuille, numerosLignes, statut, dateEnvoiStr) {
  numerosLignes.forEach(function (n) {
    if (statut === "ENVOYÉ") {
      feuille.getRange(n, EE_COL_STATUT, 1, 2).setValues([[statut, dateEnvoiStr]]);
    } else {
      feuille.getRange(n, EE_COL_STATUT).setValue(statut);
    }
  });
  SpreadsheetApp.flush();
}

/**
 * Point d'entrée de l'envoi. Prend le verrou, puis lance le traitement.
 * @param {Object} metriques  métriques de session (peut être null)
 * @param {Object} options    { simulation: true } = aucun e-mail, aucune écriture
 */
function executerEnvoiAlertes(metriques, options) {
  const simulation = !!(options && options.simulation);

  // Sans Verrou.gs : comportement d'avant (pas de verrou)
  if (typeof verrouExecuter !== "function") {
    Logger.log("[ENVOI] Verrou.gs absent : envoi sans verrou.");
    eeExecuterEnvoiInterne(metriques, simulation);
    return;
  }

  verrouExecuter("Envoi des alertes", function () {
    eeExecuterEnvoiInterne(metriques, simulation);
  }, {
    surOccupe: function (message) {
      if (metriques && metriques.alertesCritiques) metriques.alertesCritiques.push("Envoi annulé : " + message);
    }
  });
}

function eeExecuterEnvoiInterne(metriques, simulation) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuilleAlertes = ss.getSheetByName("ALERTES_A_ENVOYER");
  const feuilleAO = ss.getSheetByName(SHEET_AO);
  const feuilleParams = ss.getSheetByName(SHEET_PARAMS);

  if (!feuilleAlertes || !feuilleAO || !feuilleParams) {
    Logger.log("[ENVOI] Erreur : Feuilles introuvables.");
    if (metriques && metriques.alertesCritiques) {
      metriques.alertesCritiques.push("Envoi impossible : feuille ALERTES_A_ENVOYER, TOUS_AO ou PARAMETRES introuvable.");
    }
    return;
  }

  if (!eeEnteteAlertesConforme(feuilleAlertes)) {
    Logger.log("[ENVOI] ARRÊT : les colonnes de ALERTES_A_ENVOYER ne sont plus dans l'ordre attendu (schéma gelé).");
    if (metriques && metriques.alertesCritiques) {
      metriques.alertesCritiques.push("Envoi arrêté : en-têtes de ALERTES_A_ENVOYER modifiés (schéma attendu non respecté).");
    }
    return;
  }

  if (simulation) Logger.log("[ENVOI] *** MODE SIMULATION : aucun e-mail, aucune écriture, aucun appel IA ***");

  // Détection environnement (TEST / PRODUCTION)
  const env = eeDetecterEnvironnement();
  Logger.log(`[ENVOI] Environnement détecté : ${env.libelle} (fichier : "${env.nomFichier}")`);

  eeEtatLiens(); // LOT LC1/PIL5 : état des liens de connexion, dans le journal (lecture seule)

  const bandeauEnv = eeConstruireBandeauEnv(env);

  // ------------------------------------------------------------------
  // 0. Contrôle du quota Gmail
  // ------------------------------------------------------------------
  const quotaRestant = MailApp.getRemainingDailyQuota();
  Logger.log(`[ENVOI] Quota Gmail restant : ${quotaRestant}`);
  if (quotaRestant < 5) {
    Logger.log("[ENVOI] Quota Gmail trop bas. Envoi annulé par sécurité.");
    if (metriques && metriques.alertesCritiques) metriques.alertesCritiques.push(`Quota Gmail insuffisant : ${quotaRestant}`);
    return;
  }

  const emailReplyTo = feuilleParams.getRange("H5").getValue().toString().trim() || "237okmr@gmail.com";
  // V7.4 : clé lue via le module IA (coffre en priorité, feuille en secours transitoire)
  const clesGemini = (typeof iagLireClesGemini === "function") ? iagLireClesGemini(feuilleParams) : [];
  const apiKey = clesGemini.length > 0 ? clesGemini[0] : "";

  // Chargement des profils clients pour Job C
  const mapClients = eeChargerPromptsMetier(ss);
  Logger.log(`[ENVOI] ${mapClients.size} profil(s) client chargé(s) pour le résumé IA.`);

  // ------------------------------------------------------------------
  // 1. Charger les détails des AO
  // ------------------------------------------------------------------
  const mapAO = new Map();
  const donneesAO = feuilleAO.getDataRange().getValues();
  for (let i = 1; i < donneesAO.length; i++) {
    const id = String(donneesAO[i][0] || "").trim();
    if (id) {
      mapAO.set(id, {
        titre: donneesAO[i][5],
        maitreOuvrage: donneesAO[i][6],
        region: donneesAO[i][7],
        procedure: donneesAO[i][8],
        typeBudget: donneesAO[i][9],
        montant: donneesAO[i][10],
        dateLimite: donneesAO[i][11],
        lienDetail: donneesAO[i][12],
        lienDAO: donneesAO[i][13],
        statutTraitement: (donneesAO[i][14] || "").toString().trim().toUpperCase(),
        typePublication: donneesAO[i][15] || "Appel_Offres"
      });
    }
  }

  // ------------------------------------------------------------------
  // 2. Regrouper les alertes par ID_Client
  // ------------------------------------------------------------------
  const donneesAlertes = feuilleAlertes.getDataRange().getValues();
  const alertesParClient = new Map();
  const lignesExpirees = [];
  const lignesRejetees = [];
  const EE_STATUTS_AO_BLOQUANTS = ["REJETÉ", "ARCHIVÉ", "DOUBLON"];

  for (let i = 1; i < donneesAlertes.length; i++) {
    const statut = (donneesAlertes[i][7] || "").toString().trim().toUpperCase();
    if (statut !== "EN_ATTENTE" && statut !== "REPORTÉ") continue;

    const idClient = (donneesAlertes[i][3] || "").toString().trim();
    const idAO = String(donneesAlertes[i][1] || "").trim();
    const infoAO = mapAO.get(idAO);
    if (!idClient) continue;

    if (infoAO && verifierSiAvisExpire(infoAO.dateLimite)) {
      lignesExpirees.push(i + 1);
      if (metriques) metriques.alertesForclosesEcartees = (metriques.alertesForclosesEcartees || 0) + 1;
      continue;
    }

    if (infoAO && EE_STATUTS_AO_BLOQUANTS.indexOf(infoAO.statutTraitement) !== -1) {
      lignesRejetees.push(i + 1);
      if (metriques) metriques.alertesRejeteesEcartees = (metriques.alertesRejeteesEcartees || 0) + 1;
      continue;
    }

    if (!alertesParClient.has(idClient)) {
      alertesParClient.set(idClient, {
        clientId: idClient,
        clientNom: donneesAlertes[i][4] || "Client",
        emailsBruts: (donneesAlertes[i][5] || "").toString().trim(),
        dossiers: []
      });
    }

    const joursRestants = infoAO ? calculerJoursRestants(infoAO.dateLimite) : null;

    alertesParClient.get(idClient).dossiers.push({
      ligne: i + 1,
      idMatch: donneesAlertes[i][0],
      idAO: idAO,
      numeroAvis: donneesAlertes[i][2],
      score: parseFloat(donneesAlertes[i][9]) || 3.0,
      motif: donneesAlertes[i][10],
      details: infoAO || {},
      joursRestants: joursRestants
    });
  }

  // Les alertes forcloses sont marquées EXPIRÉ tout de suite (aucun risque).
  if (lignesExpirees.length > 0) {
    if (simulation) {
      Logger.log(`[SIMULATION] ${lignesExpirees.length} alerte(s) seraient marquée(s) EXPIRÉ.`);
    } else {
      eeEcrireStatutsLignes(feuilleAlertes, lignesExpirees, "EXPIRÉ", "");
      Logger.log(`[ENVOI] ${lignesExpirees.length} alerte(s) forclose(s) marquée(s) EXPIRÉ.`);
    }
  }

  // L'avis a été rejeté/archivé/doublonné côté TOUS_AO après sa mise en file : on
  // n'envoie pas un e-mail déjà périmé (aucun risque, comme pour les forcloses).
  if (lignesRejetees.length > 0) {
    if (simulation) {
      Logger.log(`[SIMULATION] ${lignesRejetees.length} alerte(s) seraient marquée(s) REJETÉ (AO rejeté/archivé/doublon entre-temps).`);
    } else {
      eeEcrireStatutsLignes(feuilleAlertes, lignesRejetees, "REJETÉ", "");
      Logger.log(`[ENVOI] ${lignesRejetees.length} alerte(s) écartée(s) : AO rejeté/archivé/doublon entre-temps.`);
    }
  }

  Logger.log(`[ENVOI] ${alertesParClient.size} client(s) avec alertes en attente.`);

  // ------------------------------------------------------------------
  // 3. Envoi e-mail par client — statuts écrits juste après chaque envoi
  // ------------------------------------------------------------------
  let totalEmailsEnvoyes = 0;
  let totalSimules = 0;
  const echecsEnvoi = [];
  const echecsStatut = [];
  let arretQuota = false;

  const groupes = Array.from(alertesParClient.values());

  for (let g = 0; g < groupes.length; g++) {
    const groupe = groupes[g];

    if (arretQuota) break;

    const adressesDestinataires = extraireAdressesEmails(groupe.emailsBruts);
    if (adressesDestinataires.length === 0) {
      Logger.log(`[ENVOI] Client ${groupe.clientNom} sans email valide — ignoré.`);
      echecsEnvoi.push(groupe.clientNom + " (aucune adresse e-mail valide)");
      continue;
    }

    // V7.8 : marchés ouverts par date limite, puis marchés attribués par score
    groupe.dossiers.sort(eeComparerDossiers);

    const topDossiers = groupe.dossiers.slice(0, EE_PLAFOND_DOSSIERS_PAR_EMAIL);
    const dossiersReportes = groupe.dossiers.slice(EE_PLAFOND_DOSSIERS_PAR_EMAIL);

    // ---- JOB C : génération du résumé d'accroche (jamais en simulation) ----
    let resumeIA = "";
    if (!simulation && typeof iagJobC_ResumeClient === "function" && apiKey) {
      const profil = mapClients.get(groupe.clientId);
      const promptMetier = profil ? profil.promptMetier : "";
      const topAvisPourResume = topDossiers.map(d => ({
        titre: d.details.titre || "",
        montant: d.details.montant || "",
        joursRestants: d.joursRestants
      }));
      try {
        resumeIA = iagJobC_ResumeClient(groupe.clientNom, promptMetier, topAvisPourResume, apiKey, metriques);
        if (resumeIA) {
          Logger.log(`[ENVOI Job C] ${groupe.clientNom} : "${resumeIA.substring(0, 80)}..."`);
        }
      } catch (e) {
        Logger.log(`[ENVOI Job C] Échec pour ${groupe.clientNom} : ${e.message}`);
      }
    }

    // ---- V8.0 : objet et corps, communs à tous les e-mails du client. LOT PIL6 : un e-mail par personne
    //      ayant un compte (lien direct), un e-mail groupé pour les autres adresses, un à part pour l'administrateur.
    const email = eePreparerEmail({
      clientNom: groupe.clientNom,
      dossiers: topDossiers,
      nbReportes: dossiersReportes.length,
      resumeIA: resumeIA,
      env: env,
      bandeauEnv: bandeauEnv,
      emailReplyTo: emailReplyTo
    });
    const sujet = email.sujet;
    const planEnvoi = eeConstruirePlanEnvoi(groupe.clientId, adressesDestinataires);

    // ---- Simulation : on s'arrête ici pour ce client (aucun lien émis) ----
    if (simulation) {
      groupe.dossiers.forEach(function (d, rang) {
        Logger.log("  " + (rang + 1) + ". " + (rang < EE_PLAFOND_DOSSIERS_PAR_EMAIL ? "envoyé" : "REPORTÉ") + " | " +
          (eeEstMarcheAttribue(d) ? "attribué" : (d.joursRestants === null ? "sans date" : "J-" + d.joursRestants)) +
          " | score " + d.score + " | " + d.idAO);
      });
      planEnvoi.forEach(function (p) {
        totalSimules++;
        Logger.log(`[SIMULATION] ${groupe.clientNom} → ${p.adresses.join(", ")} (${p.type}) : ${topDossiers.length} dossier(s) seraient envoyé(s), ${dossiersReportes.length} reporté(s). Sujet : "${sujet}"`);
      });
      continue;
    }

    // ---- ÉTAPE A : envoi des e-mails du plan (le résumé IA et les cartes sont communs : aucun appel IA de plus) ----
    let nbEnvoyesClient = 0;
    const adressesEchec = [];
    for (let k = 0; k < planEnvoi.length; k++) {
      const envoi = planEnvoi[k];
      if (arretQuota) { Array.prototype.push.apply(adressesEchec, envoi.adresses); continue; }

      const lienConnexion = envoi.avecLien ? eeEmettreLienPourGroupe(groupe.clientId, envoi.adresses) : null;
      let envoyeOk = false;
      try {
        GmailApp.sendEmail(
          envoi.adresses.join(", "),
          sujet,
          "",
          {
            htmlBody: email.corps(eeModeAcces(envoi), lienConnexion),
            name: env.estTest ? EE_NOM_EXPEDITEUR + " (TEST)" : EE_NOM_EXPEDITEUR,
            replyTo: emailReplyTo
          }
        );
        envoyeOk = true;
        nbEnvoyesClient++;
      } catch (e) {
        Logger.log(`[ERREUR EMAIL] ${groupe.clientNom} → ${envoi.adresses.join(", ")} : ${e.message}`);
        Array.prototype.push.apply(adressesEchec, envoi.adresses);
        if (/quota|limit|too many|service invoked too many/i.test(String(e.message))) {
          arretQuota = true;
          Logger.log("[ENVOI] Limite Gmail atteinte : arrêt des envois restants (ils repartiront au prochain passage).");
        }
      }
      eeFinaliserLien(lienConnexion, envoyeOk); // ENVOYE si l'e-mail est parti, ANNULE sinon
    }

    // Aucun e-mail parti : les alertes restent EN_ATTENTE / REPORTÉ. Au moins un parti : statuts écrits
    // (évite d'envoyer deux fois à ceux qui ont déjà reçu) et les adresses en échec sont signalées.
    if (adressesEchec.length > 0) {
      echecsEnvoi.push(groupe.clientNom + " (non reçu par : " + adressesEchec.join(", ") + ")");
    }
    if (nbEnvoyesClient === 0) continue;

    // ---- ÉTAPE B : statuts écrits IMMÉDIATEMENT (une seule tentative de reprise) ----
    const dateEnvoiStr = Utilities.formatDate(new Date(), "Africa/Douala", "yyyy-MM-dd HH:mm:ss");
    const lignesEnvoyees = topDossiers.map(d => d.ligne);
    const lignesReportees = dossiersReportes.map(d => d.ligne);

    let statutsOk = false;
    for (let essai = 1; essai <= 2 && !statutsOk; essai++) {
      try {
        eeEcrireStatutsLignes(feuilleAlertes, lignesEnvoyees, "ENVOYÉ", dateEnvoiStr);
        if (lignesReportees.length > 0) {
          eeEcrireStatutsLignes(feuilleAlertes, lignesReportees, "REPORTÉ", "");
        }
        statutsOk = true;
      } catch (eEcr) {
        Logger.log(`[ENVOI] Écriture des statuts impossible (essai ${essai}) pour ${groupe.clientNom} : ${eEcr.message}`);
        Utilities.sleep(1500);
      }
    }
    if (!statutsOk) {
      echecsStatut.push(groupe.clientNom + " (lignes " + lignesEnvoyees.join(",") + ")");
    }

    totalEmailsEnvoyes += nbEnvoyesClient;
    if (metriques && metriques.detailDistribution) {
      metriques.detailDistribution[groupe.clientNom] = topDossiers.length;
    }

    Logger.log(`[ENVOI] ${groupe.clientNom} → ${nbEnvoyesClient} e-mail(s) sur ${planEnvoi.length} (${adressesDestinataires.length} destinataire(s)) : ${topDossiers.length} envoyé(s), ${dossiersReportes.length} reporté(s). Sujet : "${sujet}"`);
  }

  // ------------------------------------------------------------------
  // 4. Bilan et signalement des problèmes
  // ------------------------------------------------------------------
  if (!simulation) {
    if (echecsEnvoi.length > 0) {
      const msg = `${echecsEnvoi.length} e-mail(s) NON envoyé(s) : ${echecsEnvoi.join(" ; ")}. Les alertes restent en attente.`;
      if (metriques && metriques.alertesCritiques) metriques.alertesCritiques.push(msg);
      if (typeof envoyerAlerteCritiqueImmediate === "function") {
        try { envoyerAlerteCritiqueImmediate("Échec d'envoi d'alertes clients", msg); } catch (eAl) {}
      }
    }
    if (echecsStatut.length > 0) {
      const msg = `E-mail envoyé mais statut NON enregistré pour : ${echecsStatut.join(" ; ")}. RISQUE DE DOUBLON : passer ces lignes à ENVOYÉ à la main.`;
      if (metriques && metriques.alertesCritiques) metriques.alertesCritiques.push(msg);
      if (typeof envoyerAlerteCritiqueImmediate === "function") {
        try { envoyerAlerteCritiqueImmediate("Statuts d'envoi non enregistrés", msg); } catch (eAl2) {}
      }
    }

    if (metriques) {
      metriques.emailsEnvoyes = (metriques.emailsEnvoyes || 0) + totalEmailsEnvoyes;
      metriques.quotaEmailsRestant = MailApp.getRemainingDailyQuota();
    }
    Logger.log(`=== Expédition terminée : ${totalEmailsEnvoyes} e-mail(s) expédié(s), ${echecsEnvoi.length} échec(s). Environnement : ${env.libelle}. ===`);
  } else {
    Logger.log(`=== SIMULATION terminée : ${totalSimules} e-mail(s) auraient été expédiés, ${echecsEnvoi.length} problème(s) détecté(s). ===`);
  }
}

/**
 * TEST DU LOT 1 — sans aucun e-mail, sans aucune écriture, sans appel IA.
 * À exécuter depuis EnvoiEmails.gs : eeTesterEnvoiSecurise
 */
function eeTesterEnvoiSecurise() {
  Logger.log("=================================================");
  Logger.log("=== TEST LOT 1 : ENVOI SÉCURISÉ (SIMULATION) ===");
  Logger.log("Fichier : " + SpreadsheetApp.getActiveSpreadsheet().getName());
  Logger.log("=================================================");

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuille = ss.getSheetByName("ALERTES_A_ENVOYER");
  Logger.log(feuille && eeEnteteAlertesConforme(feuille)
    ? "✅ En-têtes de ALERTES_A_ENVOYER conformes (colonnes H et I = Statut_Envoi, Date_Envoi)."
    : "❌ En-têtes de ALERTES_A_ENVOYER NON conformes : l'envoi réel s'arrêterait.");

  const verrou = LockService.getScriptLock();
  if (verrou.tryLock(5000)) {
    Logger.log("✅ Verrou d'envoi obtenu puis libéré.");
    verrou.releaseLock();
  } else {
    Logger.log("❌ Verrou occupé : un autre traitement est en cours.");
  }

  Logger.log("Quota Gmail restant : " + MailApp.getRemainingDailyQuota());

  const metriques = { alertesCritiques: [], detailDistribution: {} };
  executerEnvoiAlertes(metriques, { simulation: true });

  Logger.log("Alertes critiques remontées : " + (metriques.alertesCritiques.length === 0 ? "aucune" : metriques.alertesCritiques.join(" ; ")));
  Logger.log("=== FIN DU TEST LOT 1 (aucun e-mail envoyé, aucune cellule modifiée) ===");
}

/**
 * TEST V8.0 — file réelle, sans aucun e-mail, sans aucune écriture, sans appel IA, sans lien émis.
 * Affiche l'objet qui partirait pour chaque client et vérifie la taille (Gmail coupe au-delà de 102 Ko).
 * À exécuter depuis EnvoiEmails.gs : eeTesterGabaritFileReelle
 */
function eeTesterGabaritFileReelle() {
  Logger.log("=== TEST V8.0 : NOUVEAU GABARIT SUR LA FILE RÉELLE ===");
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const mapAO = {};
  ss.getSheetByName(SHEET_AO).getDataRange().getValues().forEach(function (l) {
    mapAO[String(l[0] || "").trim()] = { titre: l[5], maitreOuvrage: l[6], region: l[7], montant: l[10], dateLimite: l[11],
      lienDetail: l[12], lienDAO: l[13], typePublication: l[15] || "Appel_Offres" };
  });
  const clients = {};
  ss.getSheetByName("ALERTES_A_ENVOYER").getDataRange().getValues().slice(1).forEach(function (l) {
    const statut = String(l[7] || "").trim().toUpperCase();
    const ao = mapAO[String(l[1] || "").trim()];
    if ((statut !== "EN_ATTENTE" && statut !== "REPORTÉ") || !ao || verifierSiAvisExpire(ao.dateLimite)) return;
    (clients[l[3]] = clients[l[3]] || { nom: l[4] || "Client", dossiers: [] }).dossiers.push({
      idAO: l[1], score: parseFloat(l[9]) || 3, motif: l[10], details: ao, joursRestants: calculerJoursRestants(ao.dateLimite) });
  });
  const env = eeDetecterEnvironnement();
  Object.keys(clients).forEach(function (id) {
    const c = clients[id];
    c.dossiers.sort(eeComparerDossiers);
    const e = eePreparerEmail({ clientNom: c.nom, dossiers: c.dossiers.slice(0, EE_PLAFOND_DOSSIERS_PAR_EMAIL),
      nbReportes: Math.max(0, c.dossiers.length - EE_PLAFOND_DOSSIERS_PAR_EMAIL), resumeIA: "", env: env, bandeauEnv: "", emailReplyTo: "contact@exemple.cm" });
    const ko = Math.round(Utilities.newBlob(e.corps("DEMANDE", null)).getBytes().length / 1024);
    Logger.log((ko < 95 ? "✅ " : "❌ ") + id + " : « " + e.sujet + " » | " + e.nbOuverts + " ouvert(s), " + e.nbAttribues + " attribué(s) | " + ko + " Ko");
  });
  Logger.log("=== FIN (" + Object.keys(clients).length + " client(s) avec des avis en attente ; aucun e-mail envoyé, aucune cellule modifiée) ===");
}

/**
 * TEST DU LOT ORDRE (V7.8) — sans aucun e-mail, sans aucune écriture, sans appel IA.
 * Vérifie l'ordre sur des cas simples, puis simule l'envoi de la file réelle.
 */
function eeTesterOrdreEmail() {
  Logger.log("=== TEST LOT ORDRE : MARCHÉS OUVERTS D'ABORD ===");
  const cas = [
    { idAO: "attribue_5", score: 5, joursRestants: null, details: { typePublication: "Attribution", dateLimite: "N/A (Marché attribué)" } },
    { idAO: "ouvert_J40_5", score: 5, joursRestants: 40, details: { typePublication: "Appel_Offres" } },
    { idAO: "ouvert_sans_date", score: 5, joursRestants: null, details: { typePublication: "Appel_Offres" } },
    { idAO: "attribue_mal_classe_4", score: 4, joursRestants: null, details: { typePublication: "Appel_Offres", dateLimite: "N/A (Marché attribué)" } },
    { idAO: "ouvert_J7_3", score: 3, joursRestants: 7, details: { typePublication: "Appel_Offres" } },
    { idAO: "ouvert_J7_4", score: 4, joursRestants: 7, details: { typePublication: "Appel_Offres" } },
    { idAO: "ouvert_J4_3", score: 3.2, joursRestants: 4, details: { typePublication: "Appel_Offres" } }
  ];
  const attendu = "ouvert_J4_3 > ouvert_J7_4 > ouvert_J7_3 > ouvert_J40_5 > ouvert_sans_date > attribue_5 > attribue_mal_classe_4";
  const obtenu = cas.sort(eeComparerDossiers).map(function (d) { return d.idAO; }).join(" > ");
  const ok = obtenu === attendu;
  Logger.log((ok ? "✅ Ordre correct : " : "❌ Ordre INCORRECT : ") + obtenu);

  const metriques = { alertesCritiques: [], detailDistribution: {} };
  executerEnvoiAlertes(metriques, { simulation: true });
  Logger.log("Alertes critiques remontées : " + (metriques.alertesCritiques.length === 0 ? "aucune" : metriques.alertesCritiques.join(" ; ")));
  Logger.log(ok ? "✅ TEST RÉUSSI (aucun e-mail, aucune écriture)." : "❌ TEST EN ÉCHEC : ne pas garder cette version.");
  return ok;
}

// ============================================================================
// TEST LOT S1a — RENDU DES E-MAILS SANS ENVOI (aucun e-mail, aucune écriture)
// ============================================================================

/**
 * Construit une carte et un corps d'e-mail avec des données hostiles simulées et
 * vérifie qu'aucun HTML injecté ne survit. N'ouvre aucune feuille, n'envoie rien.
 * À exécuter depuis EnvoiEmails.gs : eeTesterRenduEmailSansEnvoi
 */
function eeTesterRenduEmailSansEnvoi() {
  let ok = 0;
  let ko = 0;
  const verifier = function (nom, condition) {
    if (condition) { ok++; Logger.log("✅ " + nom); } else { ko++; Logger.log("❌ " + nom); }
  };

  const hostile = {
    score: 4.2,
    numeroAvis: "12/AO/<img src=x onerror=alert(1)>",
    idAO: "ARMP_1",
    motif: "<script>alert('motif')</script> pertinent",
    details: {
      procedure: 'AON"><b>gras</b>',
      titre: "<b>Titre</b> & \"fournitures\" d'équipements",
      maitreOuvrage: "<iframe src=//exemple.test></iframe>MAIRE DE X",
      region: "Centre",
      montant: "1 000 000 FCFA",
      dateLimite: "'30-10-2026 12:00",
      typePublication: "Appel_Offres",
      lienDetail: "javascript:alert(1)",
      lienDAO: 'https://exemple.cm/dao?a=1&b="onmouseover="x'
    }
  };
  const carte = eeConstruireCarteDossier(hostile);
  verifier("carte : aucune balise <script>", carte.indexOf("<script") === -1);
  verifier("carte : aucune balise <img>", carte.indexOf("<img") === -1);
  verifier("carte : aucune balise <iframe>", carte.indexOf("<iframe") === -1);
  verifier("carte : aucun <b> injecté", carte.indexOf("<b>gras</b>") === -1 && carte.indexOf("<b>Titre</b>") === -1);
  verifier("carte : lien javascript: absent", carte.toLowerCase().indexOf("javascript:") === -1);
  verifier("carte : lien avec guillemet refusé (pas de bouton DAO)", carte.indexOf("Télécharger le DAO") === -1);
  verifier("carte : le texte reste lisible (échappé)", carte.indexOf("&lt;b&gt;Titre&lt;/b&gt; &amp; &quot;fournitures&quot; d&#39;équipements") !== -1);

  const normal = eeConstruireCarteDossier({
    score: 3.5, numeroAvis: "05/AONO/2026", idAO: "ARMP_2", motif: "Correspond à votre métier",
    details: {
      procedure: "AONO", titre: "Fourniture de matériel", maitreOuvrage: "MINTP", region: "Littoral",
      montant: "5 000 000 FCFA", dateLimite: "'30-10-2026 12:00", typePublication: "Appel_Offres",
      lienDetail: "https://www.armp.cm/details?type_publication=AONO&id_publication=2",
      lienDAO: "http://pridesoft.armp.cm//0903_dao_dl?type_publication=AONO&id_publication=2"
    }
  });
  verifier("carte normale : bouton « Lire l'avis » présent", normal.indexOf("Lire l'avis") !== -1);
  verifier("carte normale : bouton DAO présent", normal.indexOf("Télécharger le DAO") !== -1);
  verifier("carte normale : lien avec & correctement écrit (&amp;)",
    normal.indexOf('href="https://www.armp.cm/details?type_publication=AONO&amp;id_publication=2"') !== -1);
  verifier("carte normale : score et titre présents", normal.indexOf("3,5 sur 5") !== -1 && normal.indexOf("Fourniture de matériel") !== -1);

  const env = { nomFichier: "Hub <test>", libelle: "PRODUCTION", estTest: false };
  // V8.0 : e-mail complet, avec un marché ouvert hostile et la décision + le communiqué d'un même marché
  const jour = new Date(2026, 11, 31, 7, 25);
  const attribue = function (id, type, titre, montant) {
    return { idAO: id, score: 3, motif: "", details: { titre: titre, maitreOuvrage: "CSPH", region: "CENTRE", montant: montant,
      dateLimite: "N/A (Marché attribué)", typePublication: "Attribution",
      lienDetail: "https://www.armp.cm/details?type_publication=" + type + "&id_publication=" + id } };
  };
  const decision = attribue("1", "DEC-ATTR", "DECISION N°08/CSPH/DG DU 30 DECEMBRE 2026 PORTANT ATTRIBUTION A L’ETS X DU MARCHE RELATIF A LA REALISATION DES TRAVAUX DE CONSTRUCTION D’UNE BARRIERE DE SECURITE. MO/AC: CSPH", "249 989 738 FCFA");
  const communique = attribue("2", "COMM", "Réalisation des travaux de construction d’une barrière de sécurité", "250 000 000 FCFA");
  const envTest = { nomFichier: "Hub <test>", libelle: "TEST", estTest: true };
  const envProd = { nomFichier: "Hub <test>", libelle: "PRODUCTION", estTest: false };
  const base = { clientNom: "<u>Société</u> & Fils", nbReportes: 2, resumeIA: "Phrase <i>IA</i>", bandeauEnv: "", emailReplyTo: "contact@exemple.cm", maintenant: jour };
  const prod = eePreparerEmail(Object.assign({}, base, { env: envProd, dossiers: [hostile, communique, decision] }));
  const corps = prod.corps("DEMANDE", null);
  verifier("corps : client et phrase IA échappés", corps.indexOf("&lt;u&gt;Société&lt;/u&gt; &amp; Fils") !== -1 && corps.indexOf("<u>") === -1 && corps.indexOf("<i>") === -1);
  verifier("corps : aucune balise hostile", !/<(script|img|iframe)/i.test(corps));
  verifier("corps : nom du classeur absent en production", corps.indexOf("Hub &lt;") === -1 && corps.indexOf("PRODUCTION") === -1);
  verifier("corps : décision et communiqué sur une ligne", prod.nbAttribues === 1 && corps.indexOf("Lire la décision") !== -1 && corps.indexOf("Lire le communiqué") !== -1);
  verifier("corps : montant de la décision affiché", corps.indexOf("249\u00A0989\u00A0738\u00A0FCFA") !== -1 && corps.indexOf("250\u00A0000") === -1);
  verifier("corps : avis reportés annoncés", corps.indexOf("2 autres avis suivront") !== -1);
  verifier("deux décisions de même titre : deux lignes", eeRegrouperAttributions([decision, decision]).length === 2);
  verifier("accès sans compte : e-mail prérempli", corps.indexOf('href="mailto:contact@exemple.cm?subject=') !== -1 && corps.indexOf("Demander mon accès") !== -1);
  const perso = prod.corps("PERSONNEL", { url: "https://exemple.cm/#acces=abc" });
  verifier("accès avec compte : lien personnel", perso.indexOf('href="https://exemple.cm/#acces=abc"') !== -1 && perso.indexOf("Ouvrir mon espace") !== -1);
  verifier("lien personnel indisponible : lien simple", prod.corps("PERSONNEL", null).indexOf("Ouvrir la plateforme") !== -1);
  verifier("adresse de réponse invalide : pas de mailto", eeConstruireBlocAcces("DEMANDE", null, "X", 'a"b@c.cm').indexOf("mailto:") === -1);
  const essai = eePreparerEmail(Object.assign({}, base, { env: envTest, dossiers: [decision] }));
  verifier("test : objet préfixé et classeur affiché (échappé)", essai.sujet === "[TEST] 1 marché attribué : pistes de sous-traitance" && essai.corps("SIMPLE", null).indexOf("Hub &lt;test&gt;") !== -1);

  verifier("date : heure affichée", eeDateLisible("05-01-2027 11:00", jour).longue === "mardi 5 janvier à 11 h" && eeDateLisible("05-01-2027 11:00", jour).dans === "dans 5 jours");
  verifier("date sans heure : aucune heure inventée", eeDateLisible("'05-01-2027", jour).longue === "mardi 5 janvier");
  verifier("date estimée signalée", eeDateLisible("~08-01-2027 12:00 (Estimée: voir DAO)", jour).estimee === true);
  verifier("date absente : pas d'erreur", eeDateLisible("Non précisée", jour) === null);

  const bandeau = eeConstruireBandeauEnv({
    estTest: true, nomFichier: "Copie <script>x</script>", couleurFond: "#fff", couleurBordure: "#000", couleurTexte: "#111", libelle: "TEST"
  });
  verifier("bandeau de test : nom du fichier échappé", bandeau.indexOf("<script") === -1 && bandeau.indexOf("&lt;script&gt;") !== -1);

  Logger.log("=== RÉSULTAT : " + ok + " réussi(s), " + ko + " échec(s) ===");
  if (ko > 0) throw new Error(ko + " vérification(s) en échec (voir le journal).");
}

// ============================================================================
// DIAGNOSTIC DE LA FILE D'ENVOI — V7.2
// ============================================================================
// Ajouté après executerEnvoiAlertes(). Analyse la file ALERTES_A_ENVOYER sans
// envoyer aucun email, pour comprendre pourquoi certaines alertes restent
// bloquées en EN_ATTENTE.
// ============================================================================

/**
 * Diagnostic complet de la file d'attente d'envoi.
 * Aucun email envoyé, aucun quota consommé.
 */
function eeDiagnostiquerFileEnvoi() {
  Logger.log("=================================================");
  Logger.log("=== DIAGNOSTIC DE LA FILE D'ENVOI D'ALERTES ===");
  Logger.log("Fichier : " + SpreadsheetApp.getActiveSpreadsheet().getName());
  Logger.log("Date    : " + Utilities.formatDate(new Date(), "Africa/Douala", "yyyy-MM-dd HH:mm"));
  Logger.log("=================================================");

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuilleAlertes = ss.getSheetByName("ALERTES_A_ENVOYER");
  const feuilleClients = ss.getSheetByName("CLIENTS");
  const feuilleParams = ss.getSheetByName(SHEET_PARAMS);

  if (!feuilleAlertes || !feuilleClients || !feuilleParams) {
    Logger.log("❌ Feuilles requises introuvables.");
    return;
  }

  // ------------------------------------------------------------------------
  // 1. QUOTA GMAIL
  // ------------------------------------------------------------------------
  Logger.log("");
  Logger.log("═══════════════════════════════════════════════════");
  Logger.log("1. QUOTA GMAIL");
  Logger.log("═══════════════════════════════════════════════════");
  const quota = MailApp.getRemainingDailyQuota();
  Logger.log("  · Quota restant aujourd'hui : " + quota + " emails");
  if (quota < 5) {
    Logger.log("  🔴 Quota critique — envoi bloqué par sécurité");
  } else if (quota < 20) {
    Logger.log("  🟡 Quota bas — surveiller");
  } else {
    Logger.log("  ✓ Quota confortable");
  }

  // ------------------------------------------------------------------------
  // 2. RÉPARTITION DES ALERTES PAR STATUT
  // ------------------------------------------------------------------------
  Logger.log("");
  Logger.log("═══════════════════════════════════════════════════");
  Logger.log("2. RÉPARTITION DES ALERTES");
  Logger.log("═══════════════════════════════════════════════════");

  const dataAlertes = feuilleAlertes.getDataRange().getValues();
  const parStatut = {};
  const parClient = {};
  let total = 0;

  for (let i = 1; i < dataAlertes.length; i++) {
    const idClient = (dataAlertes[i][3] || "").toString().trim();
    const nomClient = (dataAlertes[i][4] || "").toString().trim();
    const statut = (dataAlertes[i][7] || "").toString().trim().toUpperCase();
    if (!idClient) continue;
    total++;
    parStatut[statut] = (parStatut[statut] || 0) + 1;
    if (!parClient[idClient]) parClient[idClient] = { nom: nomClient, statuts: {} };
    parClient[idClient].statuts[statut] = (parClient[idClient].statuts[statut] || 0) + 1;
  }

  Logger.log("  · Total alertes : " + total);
  Logger.log("");
  Object.keys(parStatut).sort().forEach(function (st) {
    Logger.log("    · " + st + " : " + parStatut[st]);
  });

  // ------------------------------------------------------------------------
  // 3. SIMULATION DU PROCHAIN ENVOI
  // ------------------------------------------------------------------------
  Logger.log("");
  Logger.log("═══════════════════════════════════════════════════");
  Logger.log("3. SIMULATION DU PROCHAIN ENVOI");
  Logger.log("═══════════════════════════════════════════════════");

  const mapAO = {};
  const feuilleAO = ss.getSheetByName(SHEET_AO);
  if (feuilleAO) {
    const donneesAO = feuilleAO.getDataRange().getValues();
    for (let i = 1; i < donneesAO.length; i++) {
      const id = (donneesAO[i][0] || "").toString().trim();
      if (id) {
        mapAO[id] = {
          titre: donneesAO[i][5],
          dateLimite: donneesAO[i][11],
          typePublication: donneesAO[i][15] || "Appel_Offres"
        };
      }
    }
  }

  // Analyser ce qui serait envoyé
  let aEnvoyer = 0, dejaExpire = 0, sansEmail = 0, clientInconnu = 0;
  const parClientEnvoyer = {};

  for (let i = 1; i < dataAlertes.length; i++) {
    const statut = (dataAlertes[i][7] || "").toString().trim().toUpperCase();
    if (statut !== "EN_ATTENTE" && statut !== "REPORTÉ") continue;

    const idClient = (dataAlertes[i][3] || "").toString().trim();
    const idAO = (dataAlertes[i][1] || "").toString().trim();
    const emailBrut = (dataAlertes[i][5] || "").toString().trim();

    const emailsValides = emailBrut.split(/[;,]/).map(function (e) { return e.trim(); })
      .filter(function (e) { return e && e.includes("@"); });

    if (emailsValides.length === 0) {
      sansEmail++;
      continue;
    }

    const infoAO = mapAO[idAO] || {};
    const dateLimite = (infoAO.dateLimite || "").toString();
    if (typeof verifierSiAvisExpire === "function" && verifierSiAvisExpire(dateLimite)) {
      dejaExpire++;
      continue;
    }

    aEnvoyer++;
    if (!parClientEnvoyer[idClient]) {
      parClientEnvoyer[idClient] = { nom: (dataAlertes[i][4] || "").toString(), nb: 0 };
    }
    parClientEnvoyer[idClient].nb++;
  }

  Logger.log("  · Alertes EN_ATTENTE/REPORTÉ : " + (parStatut["EN_ATTENTE"] || 0 + parStatut["REPORTÉ"] || 0));
  Logger.log("  · Dont seraient envoyées     : " + aEnvoyer);
  Logger.log("  · Dont forcloses (écartées)  : " + dejaExpire);
  Logger.log("  · Dont sans email valide     : " + sansEmail);

  Logger.log("");
  Logger.log("  Répartition par client :");
  Object.keys(parClientEnvoyer).forEach(function (id) {
    const c = parClientEnvoyer[id];
    const statuts = parClient[id] ? parClient[id].statuts : {};
    Logger.log("    · " + c.nom + " : " + c.nb + " prête(s) à envoyer");
  });

  // ------------------------------------------------------------------------
  // 4. PROBLÈMES DÉTECTÉS
  // ------------------------------------------------------------------------
  Logger.log("");
  Logger.log("═══════════════════════════════════════════════════");
  Logger.log("4. PROBLÈMES DÉTECTÉS");
  Logger.log("═══════════════════════════════════════════════════");

  const problemes = [];

  if (sansEmail > 0) {
    problemes.push("🔴 " + sansEmail + " alerte(s) sans email valide");
  }
  if (dejaExpire > 0) {
    problemes.push("🟡 " + dejaExpire + " alerte(s) forclose(s) non purgée(s)");
  }
  if (quota < 5) {
    problemes.push("🔴 Quota Gmail insuffisant (" + quota + " restant)");
  }
  if (aEnvoyer > quota) {
    problemes.push("🟡 " + aEnvoyer + " alertes à envoyer mais seulement " +
                   quota + " emails disponibles");
  }

  if (problemes.length === 0) {
    Logger.log("  ✓ Aucun problème détecté.");
    Logger.log("  → `executerEnvoiAlertes(null)` peut être lancée sans risque.");
  } else {
    problemes.forEach(function (p) { Logger.log("  " + p); });
  }

  // ------------------------------------------------------------------------
  // 5. RECOMMANDATIONS
  // ------------------------------------------------------------------------
  Logger.log("");
  Logger.log("═══════════════════════════════════════════════════");
  Logger.log("5. RECOMMANDATIONS");
  Logger.log("═══════════════════════════════════════════════════");

  if (aEnvoyer === 0) {
    Logger.log("  · Aucune alerte à envoyer — rien à faire.");
  } else if (aEnvoyer <= quota) {
    Logger.log("  · Tu peux lancer `executerEnvoiAlertes(null)`.");
    Logger.log("  · " + aEnvoyer + " email(s) seront envoyés.");
  } else {
    Logger.log("  · Envoi limité à " + quota + " emails par le quota Gmail.");
    Logger.log("  · Les alertes restantes seront REPORTÉES à demain.");
  }

  if (dejaExpire > 0) {
    Logger.log("  · Purger les " + dejaExpire + " alerte(s) forclose(s) :");
    Logger.log("    → Lancer `executerEnvoiAlertes(null)` (marquage EXPIRÉ automatique).");
  }

  Logger.log("");
  Logger.log("=================================================");
  Logger.log("FIN DU DIAGNOSTIC");
  Logger.log("=================================================");

  try {
    SpreadsheetApp.getActiveSpreadsheet().toast(
      aEnvoyer + " à envoyer / " + quota + " quota",
      "Diagnostic envoi", 10
    );
  } catch (e) {}
}
