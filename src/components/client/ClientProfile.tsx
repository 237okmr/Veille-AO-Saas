import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { ClientProfile as ClientProfileType, DescriptionProposee, CAMEROON_REGIONS, CAMEROON_PROCEDURES } from '../../types';
import {
  Building2,
  Sparkles,
  MapPin,
  Banknote,
  FileText,
  Globe,
  Save,
  RotateCw,
  Check,
  ShieldCheck,
  Tag,
  Plus,
  Trash2,
  Wand2,
  Paperclip,
  X,
  Landmark
} from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { formaterDateDouala } from '../../utils/dates';
import { lireAdresses, lireProcedures, lireRegions, selectionAEnregistrer } from '../../utils/profilCriteres';

const toArrayHelper = (val: any): string[] => {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') return val.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
};

/**
 * Nettoie une liste de mots-clés générée par l'IA : enlève les entrées invalides
 * (ex. "[object Object]", un défaut de génération) et les doublons stricts
 * (mêmes lettres, casse/espaces différents), en gardant la première apparition.
 * Ne modifie rien en base, seulement l'affichage.
 */
const nettoyerMotsCles = (val: any): string[] => {
  const vus = new Set<string>();
  const resultat: string[] = [];
  for (const mot of toArrayHelper(val)) {
    if (!mot || mot === '[object Object]') continue;
    const cle = mot.toLowerCase();
    if (vus.has(cle)) continue;
    vus.add(cle);
    resultat.push(mot);
  }
  return resultat;
};

const COULEURS_LISTE = {
  emerald: { badge: 'bg-emerald-50 text-emerald-800 border-emerald-200', titre: 'text-emerald-700' },
  rose: { badge: 'bg-rose-50 text-rose-800 border-rose-200', titre: 'text-rose-700' },
  teal: { badge: 'bg-teal-50 text-teal-800 border-teal-200', titre: 'text-teal-700' }
} as const;

interface ListeModifiableProps {
  titre: string;
  couleur: keyof typeof COULEURS_LISTE;
  valeurs: string[];
  onChange: (valeurs: string[]) => void;
  placeholder: string;
  /** Plafond déjà imposé à l'IA (IA_ProfilGen.gs) : la saisie manuelle ne doit pas le dépasser. */
  limite: number;
  /** { "Secteurs": [...], ... } — si fourni, remplace le classement alphabétique par un classement par catégorie. */
  categories?: Record<string, string[]>;
}

/** Regroupe une liste déjà triée par sa première lettre (A, B, C...), pour une liste longue. */
const grouperParLettre = (valeurs: string[]): Array<{ lettre: string; mots: string[] }> => {
  const trie = [...valeurs].sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }));
  const groupes: Array<{ lettre: string; mots: string[] }> = [];
  for (const mot of trie) {
    const lettre = (mot.trim()[0] || '#').toUpperCase();
    const dernier = groupes[groupes.length - 1];
    if (dernier && dernier.lettre === lettre) dernier.mots.push(mot);
    else groupes.push({ lettre, mots: [mot] });
  }
  return groupes;
};

/**
 * Regroupe par catégorie (Secteurs, Prestations...) plutôt que par lettre. Un mot
 * présent dans `valeurs` mais absent de `categories` (ajout manuel récent, ou
 * ancien mot jamais catégorisé) rejoint "Non classé" plutôt que d'être perdu.
 */
const CATEGORIE_NON_CLASSE = 'Non classé';
const ORDRE_CATEGORIES = ['Secteurs', 'Prestations', 'Outils & méthodes', 'Zones & marchés', CATEGORIE_NON_CLASSE];

const grouperParCategorie = (
  valeurs: string[],
  categories: Record<string, string[]>
): Array<{ lettre: string; mots: string[] }> => {
  const motsRestants = new Set(valeurs);
  const groupes: Array<{ lettre: string; mots: string[] }> = [];

  ORDRE_CATEGORIES.forEach((nomCategorie) => {
    const motsDeLaCategorie = (categories[nomCategorie] || []).filter((m) => motsRestants.has(m));
    motsDeLaCategorie.forEach((m) => motsRestants.delete(m));
    if (motsDeLaCategorie.length > 0) groupes.push({ lettre: nomCategorie, mots: motsDeLaCategorie });
  });

  // Mots jamais catégorisés (ajout manuel après la dernière génération, etc.)
  if (motsRestants.size > 0) {
    const dernier = groupes.find((g) => g.lettre === CATEGORIE_NON_CLASSE);
    if (dernier) dernier.mots.push(...motsRestants);
    else groupes.push({ lettre: CATEGORIE_NON_CLASSE, mots: Array.from(motsRestants) });
  }

  return groupes;
};

const REPLI_SEUIL = 20;

// Mêmes plafonds que côté serveur (SaaS_10_Client.gs / IA_ProfilGen.gs) : affichage
// seulement, le serveur reste la vérification qui compte.
const PLAFOND_INCLUSIONS = 180;
const PLAFOND_EXCLUSIONS = 50;
const PLAFOND_ORGANISMES = 40;

/** Liste d'étiquettes modifiable : ajouter un mot avec le champ, retirer avec la croix. */
const ListeModifiable: React.FC<ListeModifiableProps> = ({ titre, couleur, valeurs, onChange, placeholder, limite, categories }) => {
  const [nouveauMot, setNouveauMot] = useState('');
  const [recherche, setRecherche] = useState('');
  const [depliee, setDepliee] = useState(false);
  const classes = COULEURS_LISTE[couleur];
  const plafondAtteint = valeurs.length >= limite;
  const aDesCategories = !!categories && Object.keys(categories).length > 0;

  const ajouter = () => {
    const mot = nouveauMot.trim();
    if (!mot || plafondAtteint || valeurs.some((v) => v.toLowerCase() === mot.toLowerCase())) return;
    onChange([...valeurs, mot]);
    setNouveauMot('');
  };

  const retirer = (mot: string) => onChange(valeurs.filter((v) => v !== mot));

  const rechercheActive = recherche.trim().length > 0;
  const correspondances = rechercheActive
    ? valeurs.filter((v) => v.toLowerCase().includes(recherche.trim().toLowerCase()))
    : valeurs;
  // Classée par catégorie : pas de repli, les catégories suffisent déjà à aérer la liste.
  const peutReplier = !rechercheActive && !aDesCategories && valeurs.length > REPLI_SEUIL;
  const affichees = peutReplier && !depliee ? correspondances.slice(0, REPLI_SEUIL) : correspondances;

  const groupes = aDesCategories
    ? grouperParCategorie(affichees, categories!)
    // En dessous de 12 étiquettes affichées, pas besoin de classer par lettre : juste visible.
    : (affichees.length > 12 ? grouperParLettre(affichees) : [{ lettre: '', mots: affichees }]);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className={`font-semibold ${classes.titre}`}>
          {titre}{titre && ' '}
          <span className={plafondAtteint ? 'text-rose-600' : 'text-slate-400'}>({valeurs.length}/{limite})</span>
        </span>
        {valeurs.length > REPLI_SEUIL && (
          <input
            type="text"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            placeholder={`Filtrer (${valeurs.length})...`}
            className="px-2 py-0.5 text-[11px] rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 transition-colors w-32"
          />
        )}
      </div>
      <div className="space-y-1.5">
        {groupes.map((groupe, idx) => (
          <div key={groupe.lettre || idx} className={aDesCategories ? 'space-y-1' : 'flex items-start gap-1.5'}>
            {groupe.lettre && aDesCategories && (
              <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">
                {groupe.lettre} <span className="font-normal normal-case">({groupe.mots.length})</span>
              </span>
            )}
            {groupe.lettre && !aDesCategories && (
              <span className="text-[10px] font-bold text-slate-400 w-3 pt-0.5 shrink-0">
                {groupe.lettre}
              </span>
            )}
            <div className="flex flex-wrap gap-1.5">
              {groupe.mots.map((mot) => (
                <span
                  key={mot}
                  className={`inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded text-[11px] border ${classes.badge}`}
                >
                  {mot}
                  <button
                    type="button"
                    onClick={() => retirer(mot)}
                    className="rounded-full hover:bg-black/10 p-0.5 cursor-pointer"
                    aria-label={`Retirer ${mot}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        ))}
        {valeurs.length === 0 && (
          <span className="text-[11px] text-slate-400 italic">Aucun pour l'instant</span>
        )}
        {rechercheActive && correspondances.length === 0 && (
          <span className="text-[11px] text-slate-400 italic">Aucun résultat pour « {recherche} »</span>
        )}
        {peutReplier && (
          <button
            type="button"
            onClick={() => setDepliee((v) => !v)}
            className="text-[11px] font-semibold text-slate-500 hover:text-slate-700 underline cursor-pointer"
          >
            {depliee ? 'Replier' : `Voir tout (${valeurs.length})`}
          </button>
        )}
      </div>
      {plafondAtteint ? (
        <p className="text-[11px] text-rose-600 pt-1">
          Limite de {limite} atteinte — retirez un mot pour en ajouter un autre.
        </p>
      ) : (
        <div className="flex gap-1.5 pt-1">
          <input
            type="text"
            value={nouveauMot}
            onChange={(e) => setNouveauMot(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                ajouter();
              }
            }}
            placeholder={placeholder}
            className="flex-1 min-w-0 px-2 py-1 text-[11px] rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 transition-colors"
          />
          <button
            type="button"
            onClick={ajouter}
            className="flex items-center justify-center px-2 py-1 rounded-lg text-[11px] font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};

type OngletProfil = 'informations' | 'regions' | 'procedures' | 'description' | 'criteres';

export const ClientProfile: React.FC = () => {
  const [profile, setProfile] = useState<ClientProfileType | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [ongletActif, setOngletActif] = useState<OngletProfil>('informations');
  const toast = useToast();

  // Form states
  const [nom, setNom] = useState('');
  const [emailDestinataire, setEmailDestinataire] = useState('');
  const [regions, setRegions] = useState<string[]>([]);
  const [procedures, setProcedures] = useState<string[]>([]);
  const [montantMinimum, setMontantMinimum] = useState<number>(0);
  const [seuilScore, setSeuilScore] = useState<number>(3);
  const [promptMetier, setPromptMetier] = useState('');
  const [siteWeb, setSiteWeb] = useState('');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [proposingDescription, setProposingDescription] = useState(false);
  const [proposition, setProposition] = useState<DescriptionProposee | null>(null);
  const [critereInclusions, setCritereInclusions] = useState<string[]>([]);
  const [critereExclusions, setCritereExclusions] = useState<string[]>([]);
  const [critereOrganismes, setCritereOrganismes] = useState<string[]>([]);
  const [savingCriteres, setSavingCriteres] = useState(false);

  useEffect(() => {
    loadProfile();
  }, []);

  const loadProfile = async () => {
    setLoading(true);
    try {
      const res = await api.getClientProfile();
      if (res.donnees) {
        setProfile(res.donnees);
        setNom(res.donnees.nom || '');
        setEmailDestinataire(res.donnees.emailDestinataire || '');
        setRegions(lireRegions(res.donnees.regions));
        setProcedures(lireProcedures(res.donnees.procedures));
        setMontantMinimum(Number(res.donnees.montantMinimum) || 0);
        setSeuilScore(Number(res.donnees.seuilScore) || 3);
        setPromptMetier(res.donnees.promptMetier || '');
        setSiteWeb(res.donnees.siteWeb || '');
        setCritereInclusions(nettoyerMotsCles(res.donnees.profilIA?.inclusions));
        setCritereExclusions(nettoyerMotsCles(res.donnees.profilIA?.exclusions));
        setCritereOrganismes(nettoyerMotsCles(res.donnees.profilIA?.moPrioritaires));
      }
    } catch (err: any) {
      toast.error('Erreur', err.message || 'Impossible de charger le profil entreprise');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleRegion = (region: string) => {
    setRegions((prev) =>
      prev.includes(region) ? prev.filter((r) => r !== region) : [...prev, region]
    );
  };

  const handleToggleProcedure = (code: string) => {
    setProcedures((prev) =>
      prev.includes(code) ? prev.filter((p) => p !== code) : [...prev, code]
    );
  };

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    // Seuls les champs modifiés partent : le serveur n'accepte qu'une adresse, et refuserait donc
    // tout le profil d'un client qui en a plusieurs.
    const modifs: Partial<ClientProfileType> = {};
    if (nom !== (profile?.nom || '')) modifs.nom = nom;
    if (emailDestinataire !== (profile?.emailDestinataire || '')) modifs.emailDestinataire = emailDestinataire;
    const nouvellesRegions = selectionAEnregistrer(profile?.regions, regions);
    if (nouvellesRegions) modifs.regions = nouvellesRegions;
    const nouvellesProcedures = selectionAEnregistrer(profile?.procedures, procedures);
    if (nouvellesProcedures) modifs.procedures = nouvellesProcedures;
    if (montantMinimum !== (Number(profile?.montantMinimum) || 0)) modifs.montantMinimum = montantMinimum;
    if (seuilScore !== (Number(profile?.seuilScore) || 3)) modifs.seuilScore = seuilScore;
    if (Object.keys(modifs).length === 0) {
      toast.success('Profil à jour', 'Aucune modification à enregistrer.');
      return;
    }

    setSaving(true);
    try {
      const res = await api.updateClientProfile(modifs);
      if (res.donnees) {
        // Le serveur ne renvoie que la liste des champs modifiés, pas le profil.
        setProfile((prev) => (prev ? { ...prev, ...modifs } : prev));
        toast.success('Profil mis à jour', 'Les critères de veille ont été enregistrés avec succès.');
      }
    } catch (err: any) {
      toast.error('Erreur de sauvegarde', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSavePrompt = async () => {
    setSaving(true);
    try {
      const res = await api.updatePromptMetier(promptMetier);
      if (res.donnees) {
        setProfile((prev) => (prev ? { ...prev, promptMetier } : prev));
        toast.success('Description métier enregistrée', 'Les critères de ciblage utiliseront cette description.');
      }
    } catch (err: any) {
      toast.error('Erreur', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSiteWeb = async () => {
    setSaving(true);
    try {
      const res = await api.updateSiteWeb(siteWeb);
      if (res.donnees) {
        setProfile((prev) => (prev ? { ...prev, siteWeb } : prev));
        toast.success('Site web enregistré');
      }
    } catch (err: any) {
      toast.error('Erreur', err.message);
    } finally {
      setSaving(false);
    }
  };

  const PDF_MAX_OCTETS = 20 * 1024 * 1024;

  const handlePdfFile = (file: File | null) => {
    if (!file) return;
    if (file.type !== 'application/pdf') {
      toast.error('Fichier refusé', 'Seuls les fichiers PDF sont acceptés.');
      return;
    }
    if (file.size > PDF_MAX_OCTETS) {
      toast.error('Fichier trop volumineux', 'Le PDF ne doit pas dépasser 20 Mo.');
      return;
    }
    setPdfFile(file);
  };

  const handlePdfChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    handlePdfFile(e.target.files?.[0] || null);
    e.target.value = '';
  };

  const [pdfSurvole, setPdfSurvole] = useState(false);

  const handlePdfDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setPdfSurvole(false);
    handlePdfFile(e.dataTransfer.files?.[0] || null);
  };

  const fileToBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(((reader.result as string) || '').split(',')[1] || '');
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

  const handleProposerDescription = async () => {
    setProposingDescription(true);
    setProposition(null);
    try {
      if (siteWeb !== (profile?.siteWeb || '')) {
        const resSite = await api.updateSiteWeb(siteWeb);
        if (resSite.donnees) setProfile((prev) => (prev ? { ...prev, siteWeb } : prev));
      }
      const pdfBase64 = pdfFile ? await fileToBase64(pdfFile) : undefined;
      const res = await api.proposerDescriptionIA(pdfBase64, pdfFile?.name, pdfFile?.type);
      if (res.donnees) {
        setProposition(res.donnees);
      }
    } catch (err: any) {
      toast.error('Proposition impossible', err.message);
    } finally {
      setProposingDescription(false);
    }
  };

  const handleUtiliserProposition = () => {
    if (!proposition) return;
    setPromptMetier(proposition.description);
    setProposition(null);
    toast.success('Proposition appliquée', 'Vérifiez le texte puis cliquez sur « Enregistrer la description ».');
  };

  const handleRegenerateAi = async () => {
    if (
      !window.confirm(
        "Actualiser les critères va recalculer vos mots-clés et organismes prioritaires avec l'IA, et remplacera toute modification manuelle non enregistrée. Continuer ?"
      )
    ) {
      return;
    }
    setRegenerating(true);
    try {
      const res = await api.regenerateAiProfile();
      if (res.donnees) {
        setProfile((prev) => (prev ? { ...prev, profilIA: res.donnees!.profilIA } : prev));
        setCritereInclusions(nettoyerMotsCles(res.donnees.profilIA?.inclusions));
        setCritereExclusions(nettoyerMotsCles(res.donnees.profilIA?.exclusions));
        setCritereOrganismes(nettoyerMotsCles(res.donnees.profilIA?.moPrioritaires));
        toast.success('Critères sémantiques actualisés', 'Les mots-clés et inclusions/exclusions ont été recalculés.');
      }
    } catch (err: any) {
      toast.error('Erreur d’actualisation', err.message);
    } finally {
      setRegenerating(false);
    }
  };

  const handleSaveCriteres = async () => {
    setSavingCriteres(true);
    try {
      const res = await api.updateIACriteres({
        motsClesInclusion: critereInclusions,
        motsClesExclusion: critereExclusions,
        moPrioritaires: critereOrganismes
      });
      if (res.donnees) {
        setProfile((prev) => (prev ? { ...prev, profilIA: res.donnees!.profilIA } : prev));
        toast.success('Critères enregistrés', 'Vos mots-clés et organismes prioritaires ont été mis à jour.');
      }
    } catch (err: any) {
      toast.error('Erreur de sauvegarde', err.message);
    } finally {
      setSavingCriteres(false);
    }
  };

  // { "Secteurs": [...], ... } si le profil a été (ré)généré depuis le LOT S4, sinon {}.
  let categoriesInclusion: Record<string, string[]> = {};
  try {
    const brut = profile?.profilIA?.categoriesInclusion;
    if (brut) categoriesInclusion = JSON.parse(brut);
  } catch {
    categoriesInclusion = {};
  }

  if (loading) {
    return (
      <div className="p-6 space-y-6 max-w-5xl mx-auto animate-pulse">
        <div className="h-48 rounded-2xl bg-slate-200" />
        <div className="h-64 rounded-2xl bg-slate-200" />
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-5xl mx-auto">
      {/* Title */}
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900">
          Profil Entreprise & Critères de Veille
        </h2>
        <p className="text-xs text-slate-500">
          Personnalisez votre périmètre géographique, vos seuils financiers et la signature sémantique de votre société.
        </p>
      </div>

      {/* Onglets : une seule section visible à la fois, pour éviter un long scroll */}
      <nav aria-label="Sections de la page" className="flex flex-wrap gap-2 text-xs border-b border-slate-200 pb-0">
        {([
          ['informations', 'Informations'],
          ['regions', 'Régions'],
          ['procedures', 'Procédures'],
          ['description', 'Description métier'],
          ...(profile?.profilIA ? ([['criteres', 'Mots-clés & organismes']] as const) : [])
        ] as const).map(([valeur, libelle]) => (
          <button
            key={valeur}
            type="button"
            onClick={() => setOngletActif(valeur as OngletProfil)}
            className={`py-2 px-3 -mb-px rounded-t-lg font-semibold border-b-2 transition-colors cursor-pointer ${
              ongletActif === valeur
                ? 'text-teal-700 border-teal-700'
                : 'text-slate-500 border-transparent hover:text-slate-800 hover:border-slate-300'
            }`}
          >
            {libelle}
          </button>
        ))}
      </nav>

      {/* Main Form */}
      <form onSubmit={handleSaveGeneral} className="space-y-6">
        {/* Section 1: Informations Générales */}
        <div id="profil-informations" className={`p-5 rounded-2xl border border-slate-200 bg-white shadow-xs space-y-4 scroll-mt-4 ${ongletActif === 'informations' ? '' : 'hidden'}`}>
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 pb-2 border-b border-slate-100">
            <Building2 className="w-4 h-4 text-teal-700" />
            <span>Informations de l'entreprise</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Raison sociale / Nom commercial
              </label>
              <input
                type="text"
                required
                value={nom}
                onChange={(e) => setNom(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 transition-colors"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Email de réception des alertes AO
              </label>
              {lireAdresses(profile?.emailDestinataire).length > 1 ? (
                <div className="px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-100 text-slate-700">
                  {lireAdresses(profile?.emailDestinataire).map((adresse) => (
                    <p key={adresse} className="break-all">{adresse}</p>
                  ))}
                  <p className="text-[11px] text-slate-600 mt-1">
                    Pour modifier cette liste, répondez à l’un de vos e-mails d’alerte.
                  </p>
                </div>
              ) : (
                <input
                  type="email"
                  required
                  value={emailDestinataire}
                  onChange={(e) => setEmailDestinataire(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 transition-colors"
                />
              )}
            </div>
          </div>

          {/* Budget minimum & Seuil score */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Montant estimatif minimum exigé (FCFA)
              </label>
              <div className="relative">
                <input
                  type="number"
                  min="0"
                  step="1000000"
                  value={montantMinimum}
                  onChange={(e) => setMontantMinimum(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 font-mono"
                />
                <span className="absolute inset-y-0 right-0 pr-3 flex items-center text-xs text-slate-400 font-mono pointer-events-none">
                  FCFA
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Les marchés dont le montant annoncé est inférieur ne vous seront pas proposés.
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700">
                  Seuil de score de pertinence pour déclenchement d'alerte
                </label>
                <span className="text-xs font-mono font-bold text-teal-700">
                  {seuilScore} / 5
                </span>
              </div>
              <input
                type="range"
                min="1"
                max="5"
                step="0.5"
                value={seuilScore}
                onChange={(e) => setSeuilScore(Number(e.target.value))}
                className="w-full accent-teal-600 mt-2"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Seuls les avis avec une note de pertinence ≥ {seuilScore}/5 vous seront envoyés par e-mail.
              </p>
            </div>
          </div>
        </div>

        {/* Section 2: Régions cibles au Cameroun */}
        <div id="profil-regions" className={`p-5 rounded-2xl border border-slate-200 bg-white shadow-xs space-y-4 scroll-mt-4 ${ongletActif === 'regions' ? '' : 'hidden'}`}>
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <MapPin className="w-4 h-4 text-teal-700" />
              <span>Régions d'intervention ciblées au Cameroun</span>
            </div>
            <span className="text-xs font-semibold text-teal-700">
              {regions.length === 0 ? 'Toutes les régions' : `${regions.length} / ${CAMEROON_REGIONS.length} sélectionnée(s)`}
            </span>
          </div>

          <p className="text-xs text-slate-600">Sans sélection, vous recevez les avis de toutes les régions.</p>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
            {CAMEROON_REGIONS.map((r) => {
              const checked = regions.includes(r);
              return (
                <button
                  type="button"
                  key={r}
                  onClick={() => handleToggleRegion(r)}
                  className={`flex items-center justify-between p-2.5 rounded-xl border text-xs font-medium transition-all text-left ${
                    checked
                      ? 'border-teal-600 bg-teal-50 text-teal-900 font-semibold shadow-2xs'
                      : 'border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  <span>{r}</span>
                  {checked && <Check className="w-3.5 h-3.5 text-teal-700" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Section 3: Types de procédures autorisées */}
        <div id="profil-procedures" className={`p-5 rounded-2xl border border-slate-200 bg-white shadow-xs space-y-4 scroll-mt-4 ${ongletActif === 'procedures' ? '' : 'hidden'}`}>
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <FileText className="w-4 h-4 text-teal-700" />
              <span>Types d’avis à recevoir</span>
            </div>
            <span className="text-xs font-semibold text-teal-700">
              {procedures.length === 0 ? 'Tous les types' : `${procedures.length} type(s)`}
            </span>
          </div>

          <p className="text-xs text-slate-600">Sans sélection, vous recevez tous les types d’avis.</p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {CAMEROON_PROCEDURES.map((p) => {
              const checked = procedures.includes(p.code);
              return (
                <button
                  type="button"
                  key={p.code}
                  onClick={() => handleToggleProcedure(p.code)}
                  className={`flex items-center justify-between p-3 rounded-xl border text-xs font-medium transition-all text-left ${
                    checked
                      ? 'border-teal-600 bg-teal-50 text-teal-900 font-semibold shadow-2xs'
                      : 'border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  <div className="space-y-0.5">
                    <span className="font-bold text-slate-900">{p.label}</span>
                    <p className="text-[11px] text-slate-500">{p.aide}</p>
                  </div>
                  {checked && <Check className="w-4 h-4 text-teal-700 shrink-0 ml-2" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Bouton commun aux 3 onglets du profil général : on ne le cache pas tant que l'un d'eux est actif */}
        <div className={`flex justify-end ${['informations', 'regions', 'procedures'].includes(ongletActif) ? '' : 'hidden'}`}>
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-2 py-2.5 px-5 rounded-xl text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 transition-colors shadow-xs disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Enregistrement...' : 'Enregistrer le profil (régions, procédures, seuils)'}</span>
          </button>
        </div>
      </form>

      {/* Section 4: Prompt Métier & Analyse Sémantique */}
      <div id="profil-description" className={`p-5 rounded-2xl border border-slate-200 bg-white shadow-xs space-y-4 scroll-mt-4 ${ongletActif === 'description' ? '' : 'hidden'}`}>
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 pb-2 border-b border-slate-100">
          <Sparkles className="w-4 h-4 text-teal-700" />
          <span>Description Métier & Synthèse Sémantique</span>
        </div>

        {/* Sources : site web + PDF, utilisées par la proposition ci-dessous */}
        <div className="p-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 space-y-3">
          <span className="block text-xs font-semibold text-slate-700">
            Sources pour la proposition automatique
          </span>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              Site web de l'entreprise
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                  <Globe className="w-4 h-4" />
                </div>
                <input
                  type="url"
                  value={siteWeb}
                  onChange={(e) => setSiteWeb(e.target.value)}
                  placeholder="https://www.mon-entreprise.cm"
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 transition-colors"
                />
              </div>
              <button
                type="button"
                onClick={handleSaveSiteWeb}
                disabled={saving}
                className="py-2 px-3 rounded-xl text-xs font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 transition-colors"
              >
                Enregistrer le site
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              PDF de présentation (optionnel)
            </label>
            <div className="flex items-center gap-2">
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setPdfSurvole(true);
                }}
                onDragLeave={() => setPdfSurvole(false)}
                onDrop={handlePdfDrop}
                className={`flex items-center gap-2 py-2 px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  pdfSurvole
                    ? 'border-teal-400 bg-teal-50 text-teal-800'
                    : 'text-slate-700 bg-white border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Paperclip className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate max-w-[220px]">
                  {pdfFile ? pdfFile.name : pdfSurvole ? 'Déposez le PDF ici' : 'Joindre un PDF (20 Mo max), ou glissez-le ici'}
                </span>
                <input type="file" accept="application/pdf" className="hidden" onChange={handlePdfChange} />
              </label>
              {pdfFile && (
                <button
                  type="button"
                  onClick={() => setPdfFile(null)}
                  className="text-[11px] text-slate-400 hover:text-slate-600 underline cursor-pointer"
                >
                  retirer
                </button>
              )}
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={handleProposerDescription}
              disabled={proposingDescription}
              className="flex items-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 transition-colors shadow-xs disabled:opacity-50 cursor-pointer"
            >
              <Wand2 className={`w-4 h-4 ${proposingDescription ? 'animate-pulse' : ''}`} />
              <span>{proposingDescription ? 'Génération en cours...' : 'Proposer une description'}</span>
            </button>
          </div>
        </div>

        {proposition && (
          <div className="p-4 rounded-xl border border-teal-300 bg-teal-50/60 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-teal-900">Proposition générée</span>
              <span className="text-[11px] text-teal-700">
                {proposition.sources.site && proposition.sources.pdf
                  ? 'Site web + PDF'
                  : proposition.sources.pdf
                  ? 'PDF'
                  : 'Site web'}
                {proposition.tronque ? ' · raccourcie' : ''}
              </span>
            </div>
            <p className="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap">{proposition.description}</p>
            {proposition.avertissementPdf && (
              <p className="text-[11px] text-amber-700">
                ⚠ Le PDF n'a pas pu être utilisé : {proposition.avertissementPdf}
              </p>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleUtiliserProposition}
                className="flex items-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 transition-colors cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                Utiliser cette proposition
              </button>
              <button
                type="button"
                onClick={() => setProposition(null)}
                className="py-1.5 px-3 rounded-lg text-xs font-medium text-slate-600 hover:bg-white/60 transition-colors cursor-pointer"
              >
                Ignorer
              </button>
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            Description libre de votre savoir-faire et spécialités métiers
          </label>
          <textarea
            rows={4}
            value={promptMetier}
            onChange={(e) => setPromptMetier(e.target.value)}
            placeholder="Exemple : Entreprise de BTP spécialisée en terrassement, voirie urbaine, assainissement et construction d'ouvrages d'art. Nous disposons d'engins lourds à Douala et Yaoundé..."
            className="w-full p-3 text-xs rounded-xl border border-slate-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 transition-colors leading-relaxed"
          />
          <div className="flex justify-end mt-2">
            <button
              type="button"
              onClick={handleSavePrompt}
              disabled={saving}
              className="py-1.5 px-3 rounded-lg text-xs font-semibold text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 transition-colors"
            >
              Enregistrer la description
            </button>
          </div>
        </div>
      </div>

      {/* Onglet : Mots-clés & organismes (critères sémantiques IA) */}
      {profile?.profilIA && (
        <div id="profil-criteres-ia" className={`p-4 rounded-xl border border-slate-200 bg-white space-y-3 scroll-mt-4 ${ongletActif === 'criteres' ? '' : 'hidden'}`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-900">
              Critères Sémantiques Extraits
            </span>
            <div className="flex items-center gap-3">
              <span className="text-[11px] font-mono text-slate-400">
                Dernier calcul : {profile.profilIA.dernierCalcul ? formaterDateDouala(profile.profilIA.dernierCalcul) : 'Récent'}
              </span>
              <button
                type="button"
                onClick={handleRegenerateAi}
                disabled={regenerating}
                className="flex items-center gap-1.5 py-1 px-2.5 rounded-lg text-[11px] font-semibold text-amber-900 bg-amber-200/80 hover:bg-amber-300 transition-colors shadow-2xs cursor-pointer disabled:opacity-50"
              >
                <RotateCw className={`w-3 h-3 ${regenerating ? 'animate-spin' : ''}`} />
                <span>{regenerating ? 'Actualisation...' : 'Actualiser les critères'}</span>
              </button>
            </div>
          </div>

          <p className="text-[11px] text-slate-500">
            Ce sont les vrais critères utilisés pour sélectionner vos avis : vous pouvez les
            corriger vous-même, mots par mots.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <ListeModifiable
              titre="Activités & Mots cibles inclus :"
              couleur="emerald"
              valeurs={critereInclusions}
              onChange={setCritereInclusions}
              placeholder="Ajouter un mot-clé..."
              limite={PLAFOND_INCLUSIONS}
              categories={categoriesInclusion}
            />
            <ListeModifiable
              titre="Mots & Prestations exclus :"
              couleur="rose"
              valeurs={critereExclusions}
              onChange={setCritereExclusions}
              placeholder="Ajouter un mot à exclure..."
              limite={PLAFOND_EXCLUSIONS}
            />
          </div>

          <div className="pt-1 border-t border-slate-100">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 pt-3 pb-1.5">
              <Landmark className="w-3.5 h-3.5 text-teal-700" />
              <span>Organismes publics visés en priorité</span>
            </div>
            <p className="text-[11px] text-slate-500 mb-1.5">
              Les administrations, mairies, ministères ou organismes auprès desquels vous avez
              le plus de chances ou d'intérêt à décrocher un marché.
            </p>
            <ListeModifiable
              titre=""
              couleur="teal"
              valeurs={critereOrganismes}
              onChange={setCritereOrganismes}
              placeholder="Ajouter un organisme..."
              limite={PLAFOND_ORGANISMES}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <p className="text-[11px] text-slate-400">
              Rappel : « Actualiser les critères » (en haut de ce bloc) remplace ces
              modifications par un nouveau calcul de l'IA.
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleRegenerateAi}
                disabled={regenerating}
                className="flex items-center gap-1.5 py-2 px-3 rounded-lg text-[11px] font-semibold text-amber-900 bg-amber-200/80 hover:bg-amber-300 transition-colors shadow-2xs cursor-pointer disabled:opacity-50"
              >
                <RotateCw className={`w-3 h-3 ${regenerating ? 'animate-spin' : ''}`} />
                <span>{regenerating ? 'Actualisation...' : 'Actualiser avec l\'IA'}</span>
              </button>
              <button
                type="button"
                onClick={handleSaveCriteres}
                disabled={savingCriteres}
                className="flex items-center gap-2 py-2 px-4 rounded-xl text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 transition-colors shadow-xs disabled:opacity-50 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{savingCriteres ? 'Enregistrement...' : 'Enregistrer les mots-clés et organismes'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
