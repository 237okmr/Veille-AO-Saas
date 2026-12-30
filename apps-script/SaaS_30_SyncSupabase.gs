// >>> FICHIER : SaaS_30_SyncSupabase.gs <<< (NOUVEAU fichier à créer dans l'éditeur Apps Script)
/**
 * ============================================================================
 * SAAS — SYNCHRONISATION VERS SUPABASE (CHANTIER 2 — BASE EN LECTURE SEULE)
 * ============================================================================
 * Copie en LECTURE SEULE du classeur vers Supabase, pour accélérer l'affichage
 * des écrans Avis Collectés et Alertes Clients côté application. Le classeur
 * reste la référence : collecte, matching, alertes et IA sont INCHANGÉS.
 * AUCUNE écriture dans le classeur depuis ce fichier.
 *
 *   TOUS_AO (via saasAvisLireTous_, déjà existant)        -> table "avis"
 *   Alertes déjà croisées par client (via saasChargerAlertesClient,
 *   déjà existant)                                         -> table "alertes_client"
 *
 * Tout est renvoyé à chaque passage (upsert sur la clé primaire) : plus simple
 * et auto-réparateur qu'un suivi des seules nouveautés, sans risque de quotas
 * à la taille actuelle des données.
 *
 * Clés attendues dans Propriétés du script (Paramètres du projet) :
 *   SUPABASE_URL, SUPABASE_SERVICE_KEY
 *
 * LOT NUIT2 (30/12/2026) : le déclencheur passe toujours toutes les 15 minutes, mais
 * la copie n'a lieu que si le classeur a changé depuis la dernière copie réussie
 * (ou si elle a plus de 6 h), et jamais entre 2 h et 3 h (routine de nuit).
 * Lancée à la main, saasSyncSupabaseTout() copie toujours tout.
 * Test sans copie ni écriture : saasTesterDecisionSyncSupabase()
 * ============================================================================
 */

const SAAS_SUPA_TAILLE_PAQUET = 300;

function saasSupaConfig_() {
  const props = PropertiesService.getScriptProperties();
  const url = (props.getProperty('SUPABASE_URL') || '').trim();
  const cle = (props.getProperty('SUPABASE_SERVICE_KEY') || '').trim();
  if (!url || !cle) throw new Error('SUPABASE_URL ou SUPABASE_SERVICE_KEY absent des propriétés du script.');
  return { url: url, cle: cle };
}

/** Envoie un tableau de lignes vers une table Supabase, par paquets, en upsert sur la clé de conflit donnée. */
function saasSupaEnvoyerParPaquets_(table, conflictCols, lignes) {
  if (!lignes.length) return { envoyees: 0, erreurs: [] };
  const config = saasSupaConfig_();
  const endpoint = config.url + '/rest/v1/' + table + '?on_conflict=' + encodeURIComponent(conflictCols);
  const erreurs = [];
  let envoyees = 0;

  for (let i = 0; i < lignes.length; i += SAAS_SUPA_TAILLE_PAQUET) {
    const paquet = lignes.slice(i, i + SAAS_SUPA_TAILLE_PAQUET);
    const reponse = UrlFetchApp.fetch(endpoint, {
      method: 'post',
      contentType: 'application/json',
      headers: {
        apikey: config.cle,
        Authorization: 'Bearer ' + config.cle,
        Prefer: 'resolution=merge-duplicates,return=minimal'
      },
      payload: JSON.stringify(paquet),
      muteHttpExceptions: true
    });
    const code = reponse.getResponseCode();
    if (code >= 200 && code < 300) {
      envoyees += paquet.length;
    } else {
      erreurs.push('Paquet ' + (Math.floor(i / SAAS_SUPA_TAILLE_PAQUET) + 1) + ' (HTTP ' + code + ') : ' + reponse.getContentText().substring(0, 300));
    }
  }
  return { envoyees: envoyees, erreurs: erreurs };
}

/** Construit les lignes de la table "avis" à partir de TOUS_AO (réutilise saasAvisLireTous_, lecture seule). */
function saasSupaConstruireLignesAvis_() {
  const lecture = saasAvisLireTous_();
  if (lecture.erreur) throw new Error('Lecture TOUS_AO impossible : ' + lecture.erreur);
  const maintenant = new Date().toISOString();
  return lecture.avis.map(function (a) {
    return {
      id_avis: a.idAvis,
      numero_avis: a.numeroAvis || null,
      titre: a.titre || null,
      autorite: a.autorite || null,
      region: a.region || null,
      source: a.source || null,
      source_type: a.sourceType || null,
      procedure: a.procedure || null,
      montant: a.montant,
      montant_texte: a.montantTexte || null,
      date_limite: a.dateLimite || null,
      date_limite_estimee: !!a.dateLimiteEstimee,
      date_limite_texte: a.dateLimiteTexte || null,
      date_publication: a.datePublication || null,
      date_collecte: a.dateCollecte || null,
      statut: a.statut || null,
      lien: a.lien || null,
      lien_dao: a.lienDao || null,
      type_publication: a.typePublication || null,
      attributaire: a.attributaire || null,
      montant_attribue: a.montantAttribue,
      date_attribution: a.dateAttribution || null,
      recherche: a._recherche || null,
      ligne: a._ligne,
      synced_at: maintenant
    };
  });
}

/** Liste les clients actifs (onglet CLIENTS, colonne ACTIF = OUI), avec nom et e-mail. */
function saasSupaListerClientsActifs_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuille = ss.getSheetByName('CLIENTS');
  if (!feuille) return [];
  const data = feuille.getDataRange().getValues();
  const entetes = saasLireHeader(feuille);
  const idxId = entetes.indexOf('ID_CLIENT');
  const idxActif = entetes.indexOf('ACTIF');
  const idxNom = entetes.indexOf('NOM_ENTREPRISE');
  const idxEmail = entetes.indexOf('EMAIL_DESTINATAIRE');
  if (idxId < 0) return [];
  const clients = [];
  for (let i = 1; i < data.length; i++) {
    const id = (data[i][idxId] || '').toString().trim();
    if (!id) continue;
    if (idxActif >= 0) {
      const actif = (data[i][idxActif] || '').toString().trim().toUpperCase();
      if (actif !== 'OUI') continue;
    }
    clients.push({
      idClient: id,
      nomClient: idxNom >= 0 ? (data[i][idxNom] || '').toString() : '',
      emailDestinataire: idxEmail >= 0 ? (data[i][idxEmail] || '').toString() : ''
    });
  }
  return clients;
}

/**
 * Position (numéro de ligne) de chaque idMatch dans ALERTES_A_ENVOYER, lecture seule.
 * Sert uniquement de critère de départage, pour trier à l'identique de l'écran admin
 * quand plusieurs alertes partagent exactement la même date de match.
 */
function saasSupaLignesAlertesParIdMatch_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const feuille = ss.getSheetByName('ALERTES_A_ENVOYER');
  if (!feuille) return {};
  const data = feuille.getDataRange().getValues();
  const map = {};
  for (let i = 1; i < data.length; i++) {
    const idMatch = (data[i][0] || '').toString().trim();
    if (idMatch) map[idMatch] = i;
  }
  return map;
}

/** Construit les lignes "alertes_client" d'un client (réutilise saasChargerAlertesClient, lecture seule). */
function saasSupaConstruireLignesAlertesClient_(client, lignesParIdMatch) {
  const alertes = saasChargerAlertesClient(client.idClient);
  const maintenant = new Date().toISOString();
  return alertes.map(function (al) {
    return {
      id_match: al.idMatch,
      id_client: client.idClient,
      nom_client: client.nomClient || null,
      email_destinataire: client.emailDestinataire || null,
      ligne: lignesParIdMatch[al.idMatch],
      id_avis: al.idAO,
      numero_avis: al.numeroAvis || null,
      date_match: al.dateMatch || null,
      statut_pipeline: al.statutPipeline || null,
      date_envoi: al.dateEnvoi || null,
      score: al.score,
      justification: al.justification || null,
      score_mots: al.scoreMots,
      score_ia: al.scoreIA,
      titre: al.titre || null,
      maitre_ouvrage: al.maitreOuvrage || null,
      region: al.region || null,
      procedure: al.procedure || null,
      montant: al.montant || null,
      date_limite: al.dateLimite || null,
      date_publication: al.datePublication || null,
      lien_detail: al.lienDetail || null,
      lien_dao: al.lienDAO || null,
      source: al.source || null,
      type_publication: al.typePublication || null,
      lu: !!al.lu,
      etat: al.etat || null,
      note_client: al.noteClient || null,
      date_lu: al.dateLu || null,
      date_action: al.dateAction || null,
      decision: al.decision || null,
      decision_justification: al.decisionJustification || null,
      decision_lien_complementaire: al.decisionLienComplementaire || null,
      decision_par: al.decisionPar || null,
      date_decision: al.dateDecision || null,
      nb_notes: al.nbNotes || 0,
      est_expire: !!al.estExpire,
      synced_at: maintenant
    };
  });
}

/**
 * Fonction principale : synchronise TOUS_AO et les alertes de tous les clients actifs
 * vers Supabase. Ne modifie JAMAIS le classeur. À lancer manuellement pour tester,
 * puis (après validation) à appeler en fin de collecte et en fin de passage Spark.
 */
function saasSyncSupabaseTout(evenement) {
  const debut = new Date().getTime();
  const props = PropertiesService.getScriptProperties();
  // Lue AVANT la copie : une modification faite pendant la copie sera reprise au passage suivant.
  const modifie = saasSyncSupaDateModification_();

  if (evenement && evenement.triggerUid) {
    const decision = saasSyncSupaDecider_(debut, modifie, saasSyncSupaLireEtat_(props));
    Logger.log('[SYNC] ' + decision.raison);
    if (!decision.copier) return { ignoree: true, raison: decision.raison };
  }

  const resultat = { avis: null, alertes: {}, dureeMs: 0 };

  const lignesAvis = saasSupaConstruireLignesAvis_();
  resultat.avis = saasSupaEnvoyerParPaquets_('avis', 'id_avis', lignesAvis);

  const lignesParIdMatch = saasSupaLignesAlertesParIdMatch_();
  const clients = saasSupaListerClientsActifs_();
  clients.forEach(function (client) {
    const lignes = saasSupaConstruireLignesAlertesClient_(client, lignesParIdMatch);
    resultat.alertes[client.idClient] = saasSupaEnvoyerParPaquets_('alertes_client', 'id_client,id_match', lignes);
  });

  resultat.dureeMs = new Date().getTime() - debut;

  // Mémorisée seulement si tout est passé : sinon le passage suivant recommence.
  const sansErreur = [resultat.avis].concat(Object.keys(resultat.alertes).map(function (id) { return resultat.alertes[id]; }))
    .every(function (envoi) { return envoi.erreurs.length === 0; });
  if (sansErreur) props.setProperty(SAAS_SYNC_SUPA_PROP_ETAT, JSON.stringify({ copie: debut, modifie: modifie }));

  Logger.log(JSON.stringify(resultat));
  return resultat;
}

const SAAS_SYNC_SUPA_PROP_ETAT = 'SYNC_SUPABASE_ETAT';
const SAAS_SYNC_SUPA_COPIE_FORCEE_MS = 6 * 60 * 60 * 1000;
const SAAS_SYNC_SUPA_HEURE_PAUSE = 2;   // de 2 h 00 à 2 h 59, heure de Douala

/** Date (ms) de dernière modification du classeur ; 0 si Drive ne répond pas (la copie a alors lieu). */
function saasSyncSupaDateModification_() {
  try {
    return DriveApp.getFileById(SpreadsheetApp.getActiveSpreadsheet().getId()).getLastUpdated().getTime();
  } catch (e) {
    Logger.log('[SYNC] Date de modification illisible : ' + e.message);
    return 0;
  }
}

function saasSyncSupaLireEtat_(props) {
  try { return JSON.parse(props.getProperty(SAAS_SYNC_SUPA_PROP_ETAT)) || {}; } catch (e) { return {}; }
}

/** Décide si la copie doit avoir lieu. Aucune lecture ni écriture ici. */
function saasSyncSupaDecider_(maintenant, modifie, etat) {
  const heure = Number(Utilities.formatDate(new Date(maintenant), 'Africa/Douala', 'H'));
  if (heure === SAAS_SYNC_SUPA_HEURE_PAUSE) return { copier: false, raison: 'Pause pendant la routine de nuit.' };
  if (!etat.copie) return { copier: true, raison: 'Copie : aucune copie réussie mémorisée.' };
  if (maintenant - etat.copie >= SAAS_SYNC_SUPA_COPIE_FORCEE_MS) return { copier: true, raison: 'Copie de sécurité (plus de 6 h).' };
  if (!modifie || modifie !== etat.modifie) return { copier: true, raison: 'Copie : le classeur a changé.' };
  return { copier: false, raison: 'Classeur inchangé : rien à copier.' };
}

/** Test sans copie ni écriture : affiche ce que ferait le déclencheur maintenant. */
function saasTesterDecisionSyncSupabase() {
  const maintenant = new Date().getTime();
  const modifie = saasSyncSupaDateModification_();
  const etat = saasSyncSupaLireEtat_(PropertiesService.getScriptProperties());
  const enClair = function (ms) { return ms ? Utilities.formatDate(new Date(ms), 'Africa/Douala', 'dd/MM HH:mm:ss') : 'inconnue'; };
  Logger.log('Classeur modifié : ' + enClair(modifie) + ' | version copiée : ' + enClair(etat.modifie) + ' | dernière copie : ' + enClair(etat.copie));
  Logger.log('Décision : ' + saasSyncSupaDecider_(maintenant, modifie, etat).raison + ' (' + (new Date().getTime() - maintenant) + ' ms)');
}

/**
 * Déclencheur horaire (vérification toutes les 15 min) pour saasSyncSupabaseTout.
 * Installé le 28/12/2026 : sans lui, une décision/note client enregistrée dans
 * les Sheets n'est recopiée vers Supabase qu'au prochain lancement manuel, et
 * /api/client/alerts (lecture rapide Supabase) sert alors des données périmées.
 * Fonction à exécuter pour installer : saasInstallerDeclencheurSyncSupabase
 * Idempotent : si le déclencheur existe déjà pour saasSyncSupabaseTout, rien n'est créé.
 * Aucune donnée du classeur n'est modifiée ; aucune suppression de ligne.
 */
const SAAS_SYNC_SUPA_HANDLER = "saasSyncSupabaseTout";
const SAAS_SYNC_SUPA_MINUTES = 15;

function saasListerDeclencheursSyncSupabase() {
  const liste = ScriptApp.getProjectTriggers().filter(function (t) {
    return t.getHandlerFunction() === SAAS_SYNC_SUPA_HANDLER;
  });
  Logger.log("Déclencheurs " + SAAS_SYNC_SUPA_HANDLER + " : " + liste.length);
  liste.forEach(function (t) {
    Logger.log(" - " + t.getUniqueId() + " | " + t.getEventType() + " | " + t.getTriggerSource());
  });
  return liste.length;
}

function saasInstallerDeclencheurSyncSupabase() {
  const existants = saasListerDeclencheursSyncSupabase();
  if (existants > 0) {
    Logger.log("Rien à faire : le déclencheur existe déjà.");
    return "DEJA_PRESENT";
  }
  ScriptApp.newTrigger(SAAS_SYNC_SUPA_HANDLER)
    .timeBased()
    .everyMinutes(SAAS_SYNC_SUPA_MINUTES)
    .create();
  Logger.log("Déclencheur créé : " + SAAS_SYNC_SUPA_HANDLER + " toutes les " + SAAS_SYNC_SUPA_MINUTES + " minutes.");
  saasListerDeclencheursSyncSupabase();
  return "CREE";
}
