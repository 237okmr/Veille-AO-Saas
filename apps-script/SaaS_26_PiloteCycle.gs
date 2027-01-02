// >>> FICHIER : SaaS_26_PiloteCycle.gs <<< (à coller dans l'onglet du même nom)
/**
 * ============================================================================
 * SAAS — CYCLE DE VIE DU PILOTE : FIN D'ESSAI ET LISTE D'ATTENTE (V1.1 — LOT E-MAILS : nouvelle présentation)
 * ============================================================================
 * Deux fonctions de travail, à lancer à la main ou (plus tard, sur validation) par un déclencheur
 * quotidien. AUCUN déclencheur n'est créé par ce fichier.
 *
 *   saasPiloteExpirerEssais()   à la fin de l'essai : statut EXPIRE, accès coupé (compte inactif,
 *                               sessions fermées), alertes stoppées (client inactif), place libérée.
 *                               Rien n'est supprimé : toutes les lignes et données restent.
 *   saasPiloteReleverAttente()  remplit les places libres avec les demandes en LISTE_ATTENTE, de la plus
 *                               ancienne à la plus récente : chacune reçoit son lien de confirmation (48 h).
 *   saasPiloteCycleQuotidien()  enchaîne les deux, puis la relance de confirmation et le rappel de fin d'essai
 *                               (c'est elle que le déclencheur quotidien appelle).
 *
 * Ces fonctions ne font rien tant que Pilote_Auto_Actif n'est pas sur OUI dans PARAMETRES.
 * Les deux premières ont une version « simulation » (lecture seule) : saasPiloteCycleSimuler().
 * TEST (bac à sable uniquement) : saasPiloteCycleTester()
 * ============================================================================
 */

var SAAS_PILOTE_ENVOI_FIN_ESSAI = true;   // le test le coupe : aucun e-mail réel

/** Date (objet) d'une cellule de date de la feuille, ou null. */
function saasPiloteDateCellule_(valeur) {
  if (valeur instanceof Date) return isNaN(valeur.getTime()) ? null : valeur;
  const d = new Date(String(valeur || ""));
  return isNaN(d.getTime()) ? null : d;
}

/** Désactive toutes les sessions ouvertes d'un utilisateur. @return {number} sessions fermées */
function saasPiloteFermerSessions_(idUser) {
  const feuille = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SAAS_SHEET_SESSIONS);
  if (!feuille || feuille.getLastRow() < 2) return 0;
  const data = feuille.getRange(2, 1, feuille.getLastRow() - 1, 7).getValues();
  let n = 0;
  for (let i = 0; i < data.length; i++) {
    if (String(data[i][1]) === idUser && String(data[i][6]).toUpperCase() === "OUI") {
      feuille.getRange(i + 2, 7).setValue("NON");
      n++;
    }
  }
  return n;
}

/** Met ACTIF à NON pour le client indiqué (aucune suppression). */
function saasPiloteDesactiverClient_(idClient) {
  const feuille = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("CLIENTS");
  if (!feuille || !idClient) return false;
  const data = feuille.getDataRange().getValues();
  const h = data[0].map(function (v) { return String(v).trim().toUpperCase(); });
  const iId = h.indexOf("ID_CLIENT"), iActif = h.indexOf("ACTIF");
  if (iId < 0 || iActif < 0) return false;
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][iId]) === idClient) { feuille.getRange(i + 1, iActif + 1).setValue("NON"); return true; }
  }
  return false;
}

/**
 * E-mail de fin d'essai. L'accès est coupé : aucun lien de connexion, un bouton ouvre une réponse déjà rédigée.
 * @param {Object} d { nom, entreprise }
 * @param {string} adresse adresse de réponse ; "" : pas de bouton, la phrase invite à répondre à l'e-mail
 */
function saasPiloteTexteFinEssai(d, adresse) {
  const reponse = eeLienReponse(adresse, "Je souhaite continuer avec Market Advisor CM",
    "Bonjour,\n\nJe souhaite continuer la veille pour " + d.entreprise + " après l'essai.\n\nMerci de me recontacter.\n\n" + d.nom);
  return eeComposerEmail({
    sujet: "Votre essai est terminé : souhaitez-vous continuer ?",
    apercu: "Vos alertes sont suspendues, vos données sont conservées.",
    titre: "Votre essai est terminé",
    blocs: [
      "Bonjour " + d.nom + ",",
      "Votre accès pour " + d.entreprise + " et vos alertes du matin sont suspendus. Vos données sont conservées.",
      "Pour reprendre votre veille, répondez simplement à cet e-mail.",
      reponse ? { bouton: "Je souhaite continuer", reponse: reponse } : null,
      reponse ? { petit: "Ce bouton ouvre un e-mail déjà rédigé. Il vous reste à l'envoyer.", htmlSeulement: true } : null,
      "Merci d'avoir testé Market Advisor CM."
    ],
    raison: SAAS_PILOTE_RAISON_ESSAI
  });
}

/**
 * Lecture seule : les pilotes dont l'essai est terminé (ou qui le seront), sans rien modifier.
 * @return {Array<{ligne:number,email:string,fin:string,echu:boolean}>}
 */
function saasPiloteCycleLister_(feuille) {
  const derniere = feuille.getLastRow();
  const sortie = [];
  if (derniere < 2) return sortie;
  const data = feuille.getRange(2, 1, derniere - 1, SAAS_PILOTE_COL.FIN).getValues();
  for (let i = 0; i < data.length; i++) {
    if (String(data[i][SAAS_PILOTE_COL.STATUT - 1]).trim().toUpperCase() !== "ACTIF") continue;
    const fin = saasPiloteDateCellule_(data[i][SAAS_PILOTE_COL.FIN - 1]);
    sortie.push({
      ligne: i + 2,
      email: String(data[i][SAAS_PILOTE_COL.EMAIL - 1]).replace(/^'/, ""),
      fin: fin ? Utilities.formatDate(fin, SAAS_FUSEAU, "yyyy-MM-dd HH:mm") : "(date absente)",
      echu: !!fin && fin.getTime() < Date.now()
    });
  }
  return sortie;
}

/** Simulation : affiche ce que le cycle ferait, sans rien écrire. */
function saasPiloteCycleSimuler() {
  const feuille = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SAAS_SHEET_DEMANDES_PILOTE);
  if (!feuille) { Logger.log("❌ Onglet DEMANDES_PILOTE absent."); return; }
  const l = saasPiloteCycleLister_(feuille);
  const limites = saasPiloteLireLimites();
  Logger.log("=== SIMULATION DU CYCLE PILOTE (rien n'est modifié) ===");
  Logger.log("Interrupteur : " + (saasPiloteAutoActif() ? "OUI" : "NON (le cycle ne ferait rien)") + " | plafond " + limites.plafond + " | durée " + limites.duree + " jours");
  l.forEach(function (p) { Logger.log("  " + (p.echu ? "⏹ à clore " : "▶ en cours ") + p.email + " — fin " + p.fin); });
  const aClore = l.filter(function (p) { return p.echu; }).length;
  if (saasPiloteSuiviActif_(feuille)) {
    const suivi = saasPiloteLireSuivi_(feuille);
    [["RELANCE", saasPiloteRelanceDue_], ["RAPPEL", saasPiloteRappelDu_]].forEach(function (c) {
      suivi.forEach(function (r) {
        const email = saasPiloteDepuisRang_(r).email;
        if (c[1](r) && !saasPiloteDejaEnvoye_(suivi, email, c[0])) Logger.log("  ✉ " + c[0] + " à envoyer : " + email);
      });
    });
  } else {
    Logger.log("  Bienvenue, relance et rappel : désactivés (colonne " + SAAS_PILOTE_COL_EMAILS_NOM + " absente).");
  }
  const attente = saasPiloteCompterStatut_(feuille, "LISTE_ATTENTE");
  Logger.log("Actifs : " + l.length + " | à clore : " + aClore + " | en liste d'attente : " + attente + " | places libres après clôture : " + Math.max(0, limites.plafond - (l.length - aClore) - saasPiloteCompterInvitations_(feuille)));
}

function saasPiloteCompterStatut_(feuille, statut) {
  const derniere = feuille.getLastRow();
  if (derniere < 2) return 0;
  const v = feuille.getRange(2, SAAS_PILOTE_COL.STATUT, derniere - 1, 1).getValues();
  return v.filter(function (r) { return String(r[0]).trim().toUpperCase() === statut; }).length;
}

/** Liens de confirmation encore valables : ils réservent une place pour ne pas inviter plus de monde qu'il n'y en a. */
function saasPiloteCompterInvitations_(feuille) {
  const derniere = feuille.getLastRow();
  if (derniere < 2) return 0;
  const v = feuille.getRange(2, SAAS_PILOTE_COL.STATUT, derniere - 1, SAAS_PILOTE_COL.EXP_MS - SAAS_PILOTE_COL.STATUT + 1).getValues();
  let n = 0;
  v.forEach(function (r) {
    if (String(r[0]).trim().toUpperCase() === "EN_ATTENTE_CONFIRMATION" && Number(r[r.length - 1]) > Date.now()) n++;
  });
  return n;
}

/**
 * Clôture les essais terminés. Sans effet si Pilote_Auto_Actif n'est pas sur OUI.
 * @return {number} nombre de pilotes clos
 */
function saasPiloteExpirerEssais() {
  if (!saasPiloteAutoActif()) { Logger.log("Pilote_Auto_Actif n'est pas sur OUI : aucune clôture."); return 0; }
  const feuille = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SAAS_SHEET_DEMANDES_PILOTE);
  if (!feuille) return 0;
  const verrou = LockService.getScriptLock();
  if (!verrou.tryLock(20000)) { Logger.log("Verrou occupé : réessayer plus tard."); return 0; }
  const clos = [];
  try {
    const derniere = feuille.getLastRow();
    if (derniere < 2) return 0;
    const data = feuille.getRange(2, 1, derniere - 1, SAAS_PILOTE_COL.FIN).getValues();
    for (let i = 0; i < data.length; i++) {
      const rang = data[i];
      if (String(rang[SAAS_PILOTE_COL.STATUT - 1]).trim().toUpperCase() !== "ACTIF") continue;
      const fin = saasPiloteDateCellule_(rang[SAAS_PILOTE_COL.FIN - 1]);
      if (!fin || fin.getTime() >= Date.now()) continue;       // date absente : on ne clôt jamais par erreur
      const ligne = i + 2;
      const idUser = String(rang[SAAS_PILOTE_COL.ID_USER - 1]);
      const idClient = String(rang[SAAS_PILOTE_COL.ID_CLIENT - 1]);
      const user = saasTrouverUtilisateurParId(idUser);
      if (user && user.role === "CLIENT") {
        SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SAAS_SHEET_UTILISATEURS).getRange(user.ligne, 9).setValue("NON");
      }
      saasPiloteFermerSessions_(idUser);
      saasPiloteDesactiverClient_(idClient);
      feuille.getRange(ligne, SAAS_PILOTE_COL.STATUT).setValue("EXPIRE");
      feuille.getRange(ligne, SAAS_PILOTE_COL.NOTES).setValue("Essai terminé le " + saasDateMaintenant());
      saasLogger(idUser, String(rang[SAAS_PILOTE_COL.EMAIL - 1]).replace(/^'/, ""), "CLIENT", "PILOTE_EXPIRE", "Fin d'essai, accès et alertes suspendus (client " + idClient + ")", "", true);
      clos.push({
        nom: String(rang[SAAS_PILOTE_COL.NOM - 1]).replace(/^'/, ""),
        entreprise: String(rang[SAAS_PILOTE_COL.ENTREPRISE - 1]).replace(/^'/, ""),
        email: String(rang[SAAS_PILOTE_COL.EMAIL - 1]).replace(/^'/, "").trim().toLowerCase()
      });
    }
  } finally {
    verrou.releaseLock();
  }
  if (SAAS_PILOTE_ENVOI_FIN_ESSAI !== false) {
    const adresse = saasPiloteAdresseReponse_();
    clos.forEach(function (d) { saasPiloteEnvoyer_(d.email, saasPiloteTexteFinEssai(d, adresse)); });
  }
  Logger.log("Essais clos : " + clos.length);
  return clos.length;
}

/**
 * Invite, de la plus ancienne à la plus récente, les demandes en LISTE_ATTENTE tant qu'il reste des places.
 * Sans effet si Pilote_Auto_Actif n'est pas sur OUI.
 * @return {number} nombre de personnes invitées
 */
function saasPiloteReleverAttente() {
  if (!saasPiloteAutoActif()) { Logger.log("Pilote_Auto_Actif n'est pas sur OUI : aucune invitation."); return 0; }
  const feuille = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SAAS_SHEET_DEMANDES_PILOTE);
  if (!feuille) return 0;
  const verrou = LockService.getScriptLock();
  if (!verrou.tryLock(20000)) { Logger.log("Verrou occupé : réessayer plus tard."); return 0; }
  let invites = 0;
  try {
    const derniere = feuille.getLastRow();
    if (derniere < 2) return 0;
    const plafond = saasPiloteLireLimites().plafond;
    let libres = plafond - saasPiloteCompterActifs(feuille) - saasPiloteCompterInvitations_(feuille);
    if (libres <= 0) return 0;
    const data = feuille.getRange(2, 1, derniere - 1, SAAS_PILOTE_COL.FIN).getValues();
    for (let i = 0; i < data.length && libres > 0; i++) {   // l'ordre des lignes = l'ordre d'arrivée
      if (String(data[i][SAAS_PILOTE_COL.STATUT - 1]).trim().toUpperCase() !== "LISTE_ATTENTE") continue;
      const d = {
        nom: String(data[i][SAAS_PILOTE_COL.NOM - 1]).replace(/^'/, ""),
        entreprise: String(data[i][SAAS_PILOTE_COL.ENTREPRISE - 1]).replace(/^'/, ""),
        email: String(data[i][SAAS_PILOTE_COL.EMAIL - 1]).replace(/^'/, "").trim().toLowerCase(),
        secteur: String(data[i][SAAS_PILOTE_COL.SECTEUR - 1]).trim().toUpperCase()
      };
      const etat = saasPiloteInviterConfirmation(feuille, i + 2, d);
      feuille.getRange(i + 2, SAAS_PILOTE_COL.CONFIRM_PROSPECT).setValue(etat);
      saasLogger("", d.email, "", "PILOTE_INVITE", "Place libérée : lien de confirmation envoyé depuis la liste d'attente (ligne " + (i + 2) + ")", "", true);
      invites++; libres--;
    }
  } finally {
    verrou.releaseLock();
  }
  Logger.log("Invités depuis la liste d'attente : " + invites);
  return invites;
}

// ---------------------------------------------------------------------------
// LOT E-MAILS, ÉTAPE 4 : BIENVENUE, RELANCE DE CONFIRMATION, RAPPEL DE FIN D'ESSAI
// ---------------------------------------------------------------------------
// Une seule fois par personne : chaque envoi est noté dans la colonne S « Emails_Envoyes » de
// DEMANDES_PILOTE. La marque est écrite AVANT l'envoi, sous verrou : une panne peut faire manquer un
// e-mail, jamais en envoyer deux. INTERRUPTEUR : tant que la colonne n'existe pas, rien ne part.
// Mise en service, après accord : saasPiloteAjouterColonneEmails(). Aucun déclencheur de plus : la
// relance et le rappel passent par saasPiloteCycleQuotidien(), la bienvenue par saasPiloteConfirmer().

const SAAS_PILOTE_COL_EMAILS = 19;                    // colonne S
const SAAS_PILOTE_COL_EMAILS_NOM = "Emails_Envoyes";
const SAAS_PILOTE_RELANCE_APRES_HEURES = 12;          // demande du jour : relance au cycle du lendemain matin
const SAAS_PILOTE_RAPPEL_JOURS = 5;

/** MISE EN SERVICE : ajoute l'en-tête en S1. Aucune ligne modifiée. Sans effet si déjà fait. */
function saasPiloteAjouterColonneEmails() {
  const feuille = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SAAS_SHEET_DEMANDES_PILOTE);
  if (!feuille) { Logger.log("❌ Onglet DEMANDES_PILOTE absent."); return; }
  if (saasPiloteSuiviActif_(feuille)) { Logger.log("La colonne " + SAAS_PILOTE_COL_EMAILS_NOM + " existe déjà."); return; }
  if (feuille.getMaxColumns() < SAAS_PILOTE_COL_EMAILS) {
    feuille.insertColumnsAfter(feuille.getMaxColumns(), SAAS_PILOTE_COL_EMAILS - feuille.getMaxColumns());
  }
  const cellule = feuille.getRange(1, SAAS_PILOTE_COL_EMAILS);
  if (String(cellule.getValue() || "").trim() !== "") { Logger.log("⚠ S1 contient déjà autre chose : rien modifié."); return; }
  cellule.setValue(SAAS_PILOTE_COL_EMAILS_NOM).setFontWeight("bold").setBackground("#0f172a").setFontColor("#ffffff");
  feuille.setColumnWidth(SAAS_PILOTE_COL_EMAILS, 320);
  Logger.log("✅ Colonne " + SAAS_PILOTE_COL_EMAILS_NOM + " ajoutée : bienvenue, relance et rappel sont activés.");
}

/** Vrai si la colonne de suivi existe (elle sert d'interrupteur). */
function saasPiloteSuiviActif_(feuille) {
  return feuille.getMaxColumns() >= SAAS_PILOTE_COL_EMAILS &&
    String(feuille.getRange(1, SAAS_PILOTE_COL_EMAILS).getValue()).trim() === SAAS_PILOTE_COL_EMAILS_NOM;
}

function saasPiloteLireSuivi_(feuille) {
  const derniere = feuille.getLastRow();
  return derniere < 2 ? [] : feuille.getRange(2, 1, derniere - 1, SAAS_PILOTE_COL_EMAILS).getValues();
}

/** Demande lisible à partir d'une ligne de la feuille. */
function saasPiloteDepuisRang_(rang) {
  const texte = function (col) { return String(rang[col - 1]).replace(/^'/, "").trim(); };
  return {
    nom: texte(SAAS_PILOTE_COL.NOM),
    entreprise: texte(SAAS_PILOTE_COL.ENTREPRISE),
    email: texte(SAAS_PILOTE_COL.EMAIL).toLowerCase(),
    secteur: texte(SAAS_PILOTE_COL.SECTEUR).toUpperCase()
  };
}

/** Vrai si cet e-mail (code) est déjà noté pour cette adresse, sur n'importe quelle ligne. */
function saasPiloteDejaEnvoye_(data, email, code) {
  return data.some(function (r) {
    return saasPiloteDepuisRang_(r).email === email && String(r[SAAS_PILOTE_COL_EMAILS - 1]).indexOf(code + " ") !== -1;
  });
}

/** « 30 janvier 2027 » */
function saasPiloteDateLettres_(date) {
  const p = Utilities.formatDate(date, SAAS_FUSEAU, "yyyy-MM-dd").split("-").map(Number);
  return (p[2] === 1 ? "1er" : p[2]) + " " + EE_MOIS[p[1] - 1] + " " + p[0];
}

/** Jours de calendrier (heure de Douala) entre aujourd'hui et la date. */
function saasPiloteJoursAvant_(date) {
  const jour = function (d) { return Date.parse(Utilities.formatDate(d, SAAS_FUSEAU, "yyyy-MM-dd") + "T00:00:00Z"); };
  return Math.round((jour(date) - jour(new Date())) / 86400000);
}

/** Relance due : lien encore valable, envoyé depuis au moins 12 heures. */
function saasPiloteRelanceDue_(rang) {
  if (String(rang[SAAS_PILOTE_COL.STATUT - 1]).trim().toUpperCase() !== "EN_ATTENTE_CONFIRMATION") return false;
  const reste = Number(rang[SAAS_PILOTE_COL.EXP_MS - 1]) - Date.now();
  return reste > 0 && reste <= (SAAS_PILOTE_CONFIRMATION_HEURES - SAAS_PILOTE_RELANCE_APRES_HEURES) * 3600000;
}

/** Rappel dû : essai en cours depuis 5 jours au moins, fin dans 1 à 5 jours (rattrape un passage manqué). */
function saasPiloteRappelDu_(rang) {
  if (String(rang[SAAS_PILOTE_COL.STATUT - 1]).trim().toUpperCase() !== "ACTIF") return false;
  const fin = saasPiloteDateCellule_(rang[SAAS_PILOTE_COL.FIN - 1]);
  const debut = saasPiloteDateCellule_(rang[SAAS_PILOTE_COL.DEBUT - 1]);
  if (!fin || !debut || -saasPiloteJoursAvant_(debut) < SAAS_PILOTE_RAPPEL_JOURS) return false;
  const jours = saasPiloteJoursAvant_(fin);
  return jours >= 1 && jours <= SAAS_PILOTE_RAPPEL_JOURS;
}

/**
 * Envoie un e-mail au plus une fois par personne.
 * @param {string} code "BIENVENUE" | "RELANCE" | "RAPPEL"
 * @param {function(Array):boolean} condition revérifiée sous verrou sur la ligne relue
 * @param {function(Object, Array):{mail:Object, fin:function(string)}} preparer appelé sous verrou, après la marque
 * @return {string} "ENVOYÉ" | "SIMULÉ" | "ÉCHEC" | "QUOTA" | "ADRESSE_INVALIDE" | "IGNORÉ"
 */
function saasPiloteEnvoyerUneFois_(feuille, ligne, code, condition, preparer) {
  // Quota vérifié d'abord : rien n'est marqué, nouvel essai au prochain passage.
  if (SAAS_PILOTE_ENVOI_MAILS !== false && MailApp.getRemainingDailyQuota() < SAAS_PILOTE_QUOTA_MINIMUM) return "QUOTA";
  const cellule = feuille.getRange(ligne, SAAS_PILOTE_COL_EMAILS);
  const verrou = LockService.getScriptLock();
  if (!verrou.tryLock(20000)) return "IGNORÉ";
  let d, avant, prepare;
  try {
    const data = saasPiloteLireSuivi_(feuille);
    const rang = data[ligne - 2];
    if (!rang || !condition(rang)) return "IGNORÉ";
    d = saasPiloteDepuisRang_(rang);
    if (!saasEmailValide(d.email)) return "ADRESSE_INVALIDE";
    if (saasPiloteDejaEnvoye_(data, d.email, code)) return "IGNORÉ";
    avant = String(rang[SAAS_PILOTE_COL_EMAILS - 1] || "").trim();
    cellule.setValue((avant ? avant + " ; " : "") + code + " EN COURS " + saasDateMaintenant());
    SpreadsheetApp.flush();
    prepare = preparer(d, rang);
    SpreadsheetApp.flush();
  } finally {
    verrou.releaseLock();
  }
  const etat = saasPiloteEnvoyer_(d.email, prepare.mail);
  if (prepare.fin) prepare.fin(etat);
  // Une seule marque est remplacée : celle de cet envoi.
  cellule.setValue(String(cellule.getValue()).replace(code + " EN COURS", code + " " + etat));
  saasLogger("", d.email, "", "PILOTE_" + code, "E-mail " + code + " : " + etat + " (ligne " + ligne + ")", "", etat === "ENVOYÉ" || etat === "SIMULÉ");
  return etat;
}

/** Parcourt les demandes et envoie celles qui sont dues. @return {number} e-mails envoyés */
function saasPiloteEnvoyerDus_(code, condition, preparer) {
  if (!saasPiloteAutoActif()) return 0;
  const feuille = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SAAS_SHEET_DEMANDES_PILOTE);
  if (!feuille || !saasPiloteSuiviActif_(feuille)) return 0;
  let n = 0;
  saasPiloteLireSuivi_(feuille).forEach(function (rang, i) {
    if (!condition(rang)) return;
    try {
      const etat = saasPiloteEnvoyerUneFois_(feuille, i + 2, code, condition, function (d, r) { return preparer(feuille, i + 2, d, r); });
      if (etat === "ENVOYÉ" || etat === "SIMULÉ") n++;
    } catch (err) {
      Logger.log("[PILOTE] " + code + " ligne " + (i + 2) + " : " + err.message);
    }
  });
  Logger.log("E-mails " + code + " : " + n);
  return n;
}

/** Relance : nouveau lien de 48 heures. Si l'e-mail ne part pas, l'ancien lien est remis en place. */
function saasPiloteRelancerConfirmations() {
  return saasPiloteEnvoyerDus_("RELANCE", saasPiloteRelanceDue_, function (feuille, ligne, d, rang) {
    const jeton = saasLienGenererJeton();
    const empreinte = saasLienHacher(jeton);
    const zone = feuille.getRange(ligne, SAAS_PILOTE_COL.HASH, 1, 2);
    zone.setValues([[empreinte, Date.now() + SAAS_PILOTE_CONFIRMATION_HEURES * 3600000]]);
    if (SAAS_PILOTE_ENVOI_MAILS === false) SAAS_PILOTE_JETON_TEST = jeton;
    return {
      mail: saasPiloteTexteRelance(d, saasLienUrlBase() + "/#confirmer=" + jeton),
      fin: function (etat) {
        if (etat === "ENVOYÉ" || etat === "SIMULÉ") return;
        const verrou = LockService.getScriptLock();
        if (!verrou.tryLock(20000)) return;
        try {
          if (String(zone.getValues()[0][0]) === empreinte) zone.setValues([[rang[SAAS_PILOTE_COL.HASH - 1], rang[SAAS_PILOTE_COL.EXP_MS - 1]]]);
        } finally {
          verrou.releaseLock();
        }
      }
    };
  });
}

/** Rappel, 5 jours avant la fin de l'essai. */
function saasPiloteRappelerFinEssai() {
  const adresse = saasPiloteAdresseReponse_();
  return saasPiloteEnvoyerDus_("RAPPEL", saasPiloteRappelDu_, function (feuille, ligne, d, rang) {
    const fin = saasPiloteDateCellule_(rang[SAAS_PILOTE_COL.FIN - 1]);
    return { mail: saasPiloteTexteRappel(d, fin, saasPiloteJoursAvant_(fin), adresse) };
  });
}

/** Bienvenue, juste après l'ouverture de l'espace. Ne bloque jamais l'ouverture : aucune erreur ne remonte. */
function saasPiloteEnvoyerBienvenue_(idClient) {
  try {
    const feuille = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SAAS_SHEET_DEMANDES_PILOTE);
    if (!feuille || !saasPiloteSuiviActif_(feuille)) return "IGNORÉ";
    const estLui = function (r) {
      return String(r[SAAS_PILOTE_COL.ID_CLIENT - 1]) === String(idClient) && String(r[SAAS_PILOTE_COL.STATUT - 1]).trim().toUpperCase() === "ACTIF";
    };
    const i = saasPiloteLireSuivi_(feuille).findIndex(estLui);
    if (i < 0) return "IGNORÉ";
    return saasPiloteEnvoyerUneFois_(feuille, i + 2, "BIENVENUE", estLui, function (d, rang) {
      const lien = eeEmettreLienPourGroupe(idClient, [d.email]);
      return {
        mail: saasPiloteTexteBienvenue(d, saasPiloteDateCellule_(rang[SAAS_PILOTE_COL.FIN - 1]), lien ? lien.url : ""),
        fin: function (etat) { eeFinaliserLien(lien, etat === "ENVOYÉ"); }
      };
    });
  } catch (err) {
    Logger.log("[PILOTE] Bienvenue impossible : " + err.message);
    return "ÉCHEC";
  }
}

/** E-mail de bienvenue. lienPersonnel : "" si les liens personnels sont désactivés (adresse simple à la place). */
function saasPiloteTexteBienvenue(d, fin, lienPersonnel) {
  return eeComposerEmail({
    sujet: "Bienvenue : réglez votre veille en quelques minutes",
    apercu: "Complétez votre profil pour recevoir des avis plus justes.",
    titre: "Votre espace est ouvert",
    blocs: [
      "Bonjour " + d.nom + ",",
      "Votre essai pour " + d.entreprise + (fin ? " court jusqu'au " + saasPiloteDateLettres_(fin) : " a commencé") + ". " +
        (SAAS_PILOTE_MOTS_CLES[d.secteur] ? "Pour l'instant, vos avis sont choisis à partir de votre seul secteur." : "Pour l'instant, votre profil ne contient aucun mot-clé."),
      "Ajoutez vos mots-clés et vos régions : la sélection sera plus juste.",
      { bouton: "Compléter mon profil", url: lienPersonnel || saasLienUrlBase() + "/client" },
      lienPersonnel ? { petit: "Lien personnel : une seule utilisation, valable 7 jours. Ne transférez pas cet e-mail." } : null,
      { liste: "À quoi vous attendre", points: [
        "Un e-mail le matin, quand des avis vous correspondent.",
        "Une note sur 5 pour chaque avis : plus elle est haute, plus l'avis est proche de votre activité.",
        "La date limite la plus proche toujours en premier."
      ] }
    ],
    raison: SAAS_PILOTE_RAISON_ESSAI
  });
}

/** E-mail de relance, avec un nouveau lien de confirmation. */
function saasPiloteTexteRelance(d, url) {
  return eeComposerEmail({
    sujet: "Votre espace pilote vous attend",
    apercu: "Voici un nouveau lien, valable " + SAAS_PILOTE_CONFIRMATION_HEURES + " heures.",
    titre: "Il reste une étape pour ouvrir votre espace",
    blocs: [
      "Bonjour " + d.nom + ",",
      "Vous avez demandé un accès pilote pour " + d.entreprise + ", mais votre adresse n'est pas encore confirmée.",
      { bouton: "Ouvrir mon espace pilote", url: url },
      { petit: "Nouveau lien, valable " + SAAS_PILOTE_CONFIRMATION_HEURES + " heures. Il remplace le précédent." },
      "C'est notre seul rappel. Si vous avez changé d'avis, vous n'avez rien à faire."
    ],
    raison: SAAS_PILOTE_RAISON_DEMANDE
  });
}

/** E-mail de rappel avant la fin de l'essai. adresse "" : pas de bouton, la phrase invite à répondre. */
function saasPiloteTexteRappel(d, fin, jours, adresse) {
  const reponse = eeLienReponse(adresse, "Je souhaite continuer avec Market Advisor CM",
    "Bonjour,\n\nJe souhaite continuer la veille pour " + d.entreprise + " après l'essai.\n\nMerci de me recontacter.\n\n" + d.nom);
  return eeComposerEmail({
    sujet: "Votre essai se termine " + (jours === 1 ? "demain" : "dans " + jours + " jours"),
    apercu: "Répondez-nous pour garder vos alertes.",
    titre: "Votre essai se termine le " + saasPiloteDateLettres_(fin),
    blocs: [
      "Bonjour " + d.nom + ",",
      "Sans réponse de votre part, votre accès pour " + d.entreprise + " et vos alertes du matin s'arrêteront à cette date. Vos données seront conservées.",
      "Pour continuer, répondez simplement à cet e-mail.",
      reponse ? { bouton: "Je souhaite continuer", reponse: reponse } : null,
      reponse ? { petit: "Ce bouton ouvre un e-mail déjà rédigé. Il vous reste à l'envoyer.", htmlSeulement: true } : null,
      "D'ici là, votre espace reste ouvert."
    ],
    raison: SAAS_PILOTE_RAISON_ESSAI
  });
}

/**
 * Appelée chaque matin par le déclencheur : clôture, places libérées, puis relances et rappels.
 * La clôture et la liste d'attente passent d'abord : un problème d'e-mail ne peut pas les bloquer.
 */
function saasPiloteCycleQuotidien() {
  const clos = saasPiloteExpirerEssais();
  const invites = saasPiloteReleverAttente();
  let relances = 0, rappels = 0;
  try { relances = saasPiloteRelancerConfirmations(); } catch (e) { Logger.log("[PILOTE] Relances impossibles : " + e.message); }
  try { rappels = saasPiloteRappelerFinEssai(); } catch (e) { Logger.log("[PILOTE] Rappels impossibles : " + e.message); }
  Logger.log("=== CYCLE PILOTE : " + clos + " clos, " + invites + " invité(s), " + relances + " relance(s), " + rappels + " rappel(s) ===");
}

/**
 * TEST DU LOT PIL4 — fin d'essai et liste d'attente (BAC À SABLE UNIQUEMENT).
 * Aucun e-mail réel, aucune ligne supprimée ; les comptes et clients de test finissent inactifs.
 */
function saasPiloteCycleTester() {
  Logger.log("=================================================");
  Logger.log("=== TEST LOT PIL4 : FIN D'ESSAI ET LISTE D'ATTENTE ===");
  Logger.log("=================================================");
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const autorise = /sandbox|bac/i.test(ss.getName()) ||
                   String(PropertiesService.getScriptProperties().getProperty("SAAS_TEST_AUTORISE") || "").toUpperCase() === "OUI";
  if (!autorise) { Logger.log("❌ TEST ANNULÉ : ce classeur (« " + ss.getName() + " ») n'est pas un bac à sable. Rien n'a été écrit."); return; }
  const feuille = ss.getSheetByName(SAAS_SHEET_DEMANDES_PILOTE);
  if (!feuille || String(feuille.getRange(1, SAAS_PILOTE_COL.FIN).getValue()).trim() !== "Date_Fin_Essai") {
    Logger.log("❌ TEST ANNULÉ : colonnes manquantes (saasPiloteAjouterColonnesAuto)."); return;
  }
  let ok = 0, ko = 0;
  const verifier = function (nom, condition, detail) {
    Logger.log((condition ? "  ✅ " : "  ❌ ") + nom + (detail ? " — " + detail : ""));
    if (condition) ok++; else ko++;
  };
  const evt = { parameter: { ip: "203.0.113.99" }, headers: {} };
  const demander = function (email) {
    return JSON.parse(saasPiloteDemande({ nom: "Test Cycle", entreprise: "Entreprise Cycle " + email.split("@")[0], email: email, secteur: "BTP" }, evt).getContent());
  };
  const confirmer = function (jeton) { return JSON.parse(saasPiloteConfirmer({ jeton: jeton }, evt).getContent()); };
  const trouver = function (email) {
    const n = feuille.getLastRow();
    const data = feuille.getRange(2, 1, n - 1, SAAS_PILOTE_COL.FIN).getValues();
    for (let i = 0; i < data.length; i++) {
      if (String(data[i][SAAS_PILOTE_COL.EMAIL - 1]).replace(/^'/, "").toLowerCase() === email) return { ligne: i + 2, rang: data[i] };
    }
    return null;
  };
  const statut = function (email) { const t = trouver(email); return t ? String(t.rang[SAAS_PILOTE_COL.STATUT - 1]) : ""; };
  const nettoyerCache = function () {
    try {
      const c = CacheService.getScriptCache();
      const h = saasLimiteEmpreinte("203.0.113.99");
      c.remove("LKE_" + h); c.remove("LKB_" + h);
      c.remove("PILOTE_H_" + Utilities.formatDate(new Date(), SAAS_FUSEAU, "yyyyMMddHH"));
    } catch (err) {}
  };

  const stamp = Date.now();
  const A = "pil4-a-" + stamp + "@example.com", B = "pil4-b-" + stamp + "@example.com", C = "pil4-c-" + stamp + "@example.com";
  const avant = { auto: SAAS_PILOTE_FORCER_AUTO, plafond: SAAS_PILOTE_FORCER_PLAFOND, mails: SAAS_PILOTE_ENVOI_MAILS, fin: SAAS_PILOTE_ENVOI_FIN_ESSAI };
  const alerteAvant = SAAS_LIMITE_ALERTE_EMAIL;
  const ids = [];
  nettoyerCache();
  try {
    SAAS_PILOTE_ENVOI_MAILS = false; SAAS_PILOTE_ENVOI_FIN_ESSAI = false; SAAS_LIMITE_ALERTE_EMAIL = false;

    // 0. Restes d'anciens tests (lignes marquées TEST encore en attente) : mises à l'écart pour ne pas fausser l'ordre d'arrivée
    const nl = feuille.getLastRow();
    if (nl >= 2) {
      const vieux = feuille.getRange(2, 1, nl - 1, SAAS_PILOTE_COL.NOTES).getValues();
      vieux.forEach(function (r, i) {
        const st = String(r[SAAS_PILOTE_COL.STATUT - 1]);
        if ((st === "LISTE_ATTENTE" || st === "EN_ATTENTE_CONFIRMATION") && /^TEST/.test(String(r[SAAS_PILOTE_COL.NOTES - 1]))) {
          feuille.getRange(i + 2, SAAS_PILOTE_COL.STATUT).setValue("REFUSE");
        }
      });
    }

    // 1. Interrupteur NON : rien ne bouge
    SAAS_PILOTE_FORCER_AUTO = false;
    verifier("1. Interrupteur NON : ni clôture ni invitation", saasPiloteExpirerEssais() === 0 && saasPiloteReleverAttente() === 0);

    // Mise en place : plafond = (actifs actuels + 1), donc A occupe la dernière place
    SAAS_PILOTE_FORCER_AUTO = true;
    SAAS_PILOTE_FORCER_PLAFOND = 1000;
    SAAS_PILOTE_JETON_TEST = "";
    demander(A);
    const rA = confirmer(SAAS_PILOTE_JETON_TEST);
    verifier("2a. Pilote A ouvert (200)", rA.succes === true && !!rA.donnees, "code " + rA.code);
    if (rA.donnees) ids.push(rA.donnees.idUser);
    const idUserA = rA.donnees ? rA.donnees.idUser : "";
    const idClientA = rA.donnees ? rA.donnees.idClient : "";
    SAAS_PILOTE_FORCER_PLAFOND = saasPiloteCompterActifs(feuille);   // plafond atteint
    demander(B);
    demander(C);
    verifier("2b. B et C arrivent en liste d'attente (plafond atteint)", statut(B) === "LISTE_ATTENTE" && statut(C) === "LISTE_ATTENTE");

    // 3. Essai de A en cours : rien à clore, aucune place libre
    const nLignes = feuille.getLastRow();
    verifier("3. Essai en cours : aucune clôture, aucune invitation", saasPiloteExpirerEssais() === 0 && saasPiloteReleverAttente() === 0 && statut(A) === "ACTIF");

    // 4. Fin d'essai de A (date reculée)
    const nSess = ss.getSheetByName(SAAS_SHEET_SESSIONS).getLastRow(), nUsers = ss.getSheetByName(SAAS_SHEET_UTILISATEURS).getLastRow(), nCli = ss.getSheetByName("CLIENTS").getLastRow();
    SAAS_PILOTE_JETON_TEST = "";
    const sessionA = saasCreerSession(idUserA, "203.0.113.99", "test");
    feuille.getRange(trouver(A).ligne, SAAS_PILOTE_COL.FIN).setValue("2020-01-01 00:00:00");
    const clos = saasPiloteExpirerEssais();
    verifier("4a. Un seul pilote clos", clos === 1, "clos " + clos);
    verifier("4b. Statut EXPIRE, ligne conservée", statut(A) === "EXPIRE" && feuille.getLastRow() === nLignes);
    const uA = saasTrouverUtilisateurParId(idUserA);
    verifier("4c. Compte inactif, aucune ligne supprimée (utilisateurs, clients)", uA && uA.actif === "NON" && ss.getSheetByName(SAAS_SHEET_UTILISATEURS).getLastRow() === nUsers + 0 && ss.getSheetByName("CLIENTS").getLastRow() === nCli);
    verifier("4d. Session de A fermée : le jeton ne vaut plus rien", !saasVerifierToken(sessionA.token));
    const cd = ss.getSheetByName("CLIENTS").getDataRange().getValues();
    const hh = cd[0].map(function (v) { return String(v).trim().toUpperCase(); });
    const rangCli = cd.filter(function (r) { return String(r[hh.indexOf("ID_CLIENT")]) === idClientA; })[0];
    verifier("4e. Client inactif : les alertes sont stoppées", !!rangCli && String(rangCli[hh.indexOf("ACTIF")]) === "NON");
    verifier("4f. Reconnexion par lien refusée (compte inactif)", saasLienDestinataireEligible(uA).ok === false);
    verifier("4g. Le plafond est libéré (0 actif)", saasPiloteCompterActifs(feuille) === SAAS_PILOTE_FORCER_PLAFOND - 1);

    // 5. Idempotence
    verifier("5. Deuxième passage : rien à clore", saasPiloteExpirerEssais() === 0);

    // 6. Liste d'attente : une place libre, B (arrivé avant C) est invité, pas C
    SAAS_PILOTE_JETON_TEST = "";
    const invites = saasPiloteReleverAttente();
    verifier("6a. Une seule invitation (une seule place libre)", invites === 1, "invités " + invites);
    verifier("6b. B (le plus ancien) invité avec un jeton, C attend toujours", statut(B) === "EN_ATTENTE_CONFIRMATION" && /^[0-9a-f]{64}$/.test(SAAS_PILOTE_JETON_TEST) && statut(C) === "LISTE_ATTENTE");
    const jetonB = SAAS_PILOTE_JETON_TEST;
    verifier("6c. Invitation en attente = place réservée : pas d'autre invitation", saasPiloteReleverAttente() === 0 && statut(C) === "LISTE_ATTENTE");

    // 7. B confirme : ouvert ; la liste d'attente ne bouge plus (plafond atteint)
    const rB = confirmer(jetonB);
    verifier("7a. B confirme : espace ouvert (200)", rB.succes === true, "code " + rB.code);
    if (rB.donnees) ids.push(rB.donnees.idUser);
    verifier("7b. C reste en liste d'attente", saasPiloteReleverAttente() === 0 && statut(C) === "LISTE_ATTENTE");

    // 8. Cycle quotidien complet
    feuille.getRange(trouver(B).ligne, SAAS_PILOTE_COL.FIN).setValue("2020-01-01 00:00:00");
    SAAS_PILOTE_JETON_TEST = "";
    saasPiloteCycleQuotidien();
    verifier("8. Cycle quotidien : B clos, C invité", statut(B) === "EXPIRE" && statut(C) === "EN_ATTENTE_CONFIRMATION" && /^[0-9a-f]{64}$/.test(SAAS_PILOTE_JETON_TEST));
    verifier("9. Simulation en lecture seule : n'écrit rien", (function () { const n = feuille.getLastRow(); const s = statut(C); saasPiloteCycleSimuler(); return feuille.getLastRow() === n && statut(C) === s; })());
  } catch (err) {
    Logger.log("  ❌ Exception pendant le test : " + err.message);
    ko++;
  } finally {
    try {
      const fu = ss.getSheetByName(SAAS_SHEET_UTILISATEURS);
      ids.forEach(function (id) {
        const u = saasTrouverUtilisateurParId(id);
        if (u) { fu.getRange(u.ligne, 9).setValue("NON"); saasPiloteDesactiverClient_(u.idClient); saasPiloteFermerSessions_(id); }
      });
      [A, B, C].forEach(function (m) { const t = trouver(m); if (t && !t.rang[SAAS_PILOTE_COL.NOTES - 1]) feuille.getRange(t.ligne, SAAS_PILOTE_COL.NOTES).setValue("TEST PIL4"); });
    } catch (err) {}
    nettoyerCache();
    SAAS_PILOTE_FORCER_AUTO = avant.auto; SAAS_PILOTE_FORCER_PLAFOND = avant.plafond;
    SAAS_PILOTE_ENVOI_MAILS = avant.mails; SAAS_PILOTE_ENVOI_FIN_ESSAI = avant.fin; SAAS_LIMITE_ALERTE_EMAIL = alerteAvant;
  }
  Logger.log("");
  Logger.log("=== RÉSULTAT : " + ok + " contrôle(s) réussi(s), " + ko + " échec(s) ===");
}

/**
 * TEST DES TEXTES (LOT E-MAILS) — aucun e-mail, aucune écriture : utilisable en production.
 * Vérifie les 8 e-mails : texte et HTML présents, saisies du visiteur neutralisées, boutons attendus.
 * À exécuter depuis SaaS_26_PiloteCycle.gs : saasPiloteTesterTextes
 */
function saasPiloteTesterTextes() {
  let echecs = 0;
  const d = { nom: "<b>Awa</b>", entreprise: "BTP & <i>Co</i>", email: "a@b.cm", secteur: "BTP" };
  const lien = "https://exemple.cm/#confirmer=" + "a".repeat(64);
  const cas = [
    ["Accusé de réception", saasPiloteTexteConfirmation(d), "Voir les avis ouverts"],
    ["Lien de confirmation", saasPiloteTexteLien(d, lien, 30), 'href="' + lien + '"'],
    ["Liste d'attente", saasPiloteTexteAttente(d), "Voir les avis ouverts"],
    ["Fin d'essai", saasPiloteTexteFinEssai(d, "contact@exemple.cm"), 'href="mailto:contact@exemple.cm?subject='],
    ["Fin d'essai sans adresse", saasPiloteTexteFinEssai(d, ""), "répondez simplement"],
    ["Bienvenue", saasPiloteTexteBienvenue(d, new Date(2027, 0, 30, 14, 0), "https://exemple.cm/#acces=abc"), 'href="https://exemple.cm/#acces=abc"'],
    ["Bienvenue sans lien personnel", saasPiloteTexteBienvenue(d, null, ""), "Compléter mon profil"],
    ["Relance de confirmation", saasPiloteTexteRelance(d, lien), 'href="' + lien + '"'],
    ["Rappel de fin d'essai", saasPiloteTexteRappel(d, new Date(2027, 0, 30, 14, 0), 5, "contact@exemple.cm"), "30 janvier 2027"],
    ["Pièce à renouveler", saasAlerteCoffreFortEmail_(d.entreprise, "CNPS", "A_RENOUVELER"), "Ouvrir mon espace"],
    ["Pièce expirée", saasAlerteCoffreFortEmail_(d.entreprise, "ANR", "EXPIRE"), "a expiré"],
    ["Pièce de type inconnu", saasAlerteCoffreFortEmail_(d.entreprise, "<img src=x>", "EXPIRE"), "pièce administrative"]
  ];
  cas.forEach(function (c) {
    const m = c[1];
    const ok = !!m.sujet && m.sujet.length <= 70 && m.html.indexOf(c[2]) !== -1 && m.texte.indexOf("Market Advisor CM") !== -1 &&
      !/<(b>Awa|i>Co|img)/.test(m.html) && !/undefined|\[object/.test(m.html + m.texte + m.sujet);
    Logger.log((ok ? "✅ " : "❌ ") + c[0] + " : « " + m.sujet + " »");
    if (!ok) echecs++;
  });
  const confirmation = saasPiloteTexteLien(d, lien, 30).texte;
  if (confirmation.indexOf(lien) === -1) { echecs++; Logger.log("❌ Version texte sans le lien de confirmation"); }
  if (saasPiloteTexteFinEssai(d, "contact@exemple.cm").html.indexOf("Ouvrir mon espace") !== -1) { echecs++; Logger.log("❌ Fin d'essai : lien de connexion affiché"); }
  Logger.log(echecs === 0 ? "🟢 Les e-mails sont conformes. Aucun envoi." : "🔴 " + echecs + " échec(s).");
}
