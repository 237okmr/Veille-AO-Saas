import React, { useRef, useState } from 'react';
import { useLangue } from '../../context/LangueContext';
import { CleAccueil, formatterDateLimite } from '../../i18n/accueil';
import { PHRASES_PARCOURS } from '../../i18n/parcours';
import { formaterDateDouala, joursRestantsDouala } from '../../utils/dates';
import { AvisAccueil, DonneesAccueil, MetierAccueil, motCleDuTitre } from '../../utils/accueilAvis';
import { AvisParMetier, EtatAccueil, LIBELLES_METIER, SourceAvis, useMontant } from './AvisParMetier';

const ETAPES: CleAccueil[] = ['etape1', 'etape2', 'etape3', 'etape4'];

/** Les deux métiers visés en premier suivent « Tous ». */
const ORDRE_METIERS: MetierAccueil[] = ['TOUS', 'ETUDES', 'BTP', 'FOURNITURES', 'INFORMATIQUE', 'SANTE'];

const ANNEAU = 'focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-focus';

interface ParcoursAccueilProps {
  donnees: DonneesAccueil | null;
  etat: EtatAccueil;
  metier: MetierAccueil;
  onMetier: (metier: MetierAccueil) => void;
  /** Avis réel servant d'exemple (alerte et étape « Décider »). */
  exemple: { avis: AvisAccueil; metier: MetierAccueil } | null;
  onOpenExempleAlerte?: () => void;
  metierExemple?: string;
}

const Bientot: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="mt-4 px-3.5 py-3 rounded-champ border border-dashed border-champ text-sm text-slate-600">{children}</p>
);

/** Étape 2 : l'écran de décision de l'espace client, sur un avis réel. Le choix n'est enregistré nulle part. */
const EtapeDecider: React.FC<{ avis: AvisAccueil; metier: MetierAccueil }> = ({ avis, metier }) => {
  const { t, langue } = useLangue();
  const montant = useMontant();
  const [decision, setDecision] = useState<CleAccueil | null>(null);
  const jours = Math.max(0, joursRestantsDouala(avis.dateLimite) ?? 0);
  const mot = motCleDuTitre(avis.titreOfficiel, metier);

  const faits: [string, string][] = [
    [t('acheteur'), [avis.autorite, avis.region].filter(Boolean).join(' · ') || '—'],
    [t('budget'), montant(avis.montantFcfa)],
    [t('dateLimite'), `${formatterDateLimite(avis.dateLimite, langue)}, ${t(jours === 1 ? 'jourRestant' : 'joursRestants', { n: jours })}`]
  ];
  const choix: [CleAccueil, string][] = [
    ['decisionGo', 'bg-emerald-700 border-emerald-700 text-white'],
    ['decisionNoGo', 'bg-erreur border-erreur text-white'],
    ['decisionAttente', 'bg-slate-600 border-slate-600 text-white']
  ];

  return (
    <>
      <div className="rounded-carte border border-ligne bg-page p-4">
        <SourceAvis source={avis.source} international={avis.international} />
        <h3 title={avis.titreOfficiel} className="mt-1 font-titre font-bold text-base leading-snug text-encre text-pretty">{avis.titre}</h3>
        <dl className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-3">
          {faits.map(([nom, valeur]) => (
            <div key={nom}>
              <dt className="text-[0.8125rem] text-discret">{nom}</dt>
              <dd className="text-sm font-semibold text-encre break-words">{valeur}</dd>
            </div>
          ))}
        </dl>
        {mot && <p className="mt-3 text-sm text-slate-700">{t('parcoursPourquoi', { mot })}</p>}
        <div role="group" aria-label={t('etape2')} className="mt-3.5 grid grid-cols-3 gap-2">
          {choix.map(([cle, actif]) => (
            <button
              key={cle}
              type="button"
              aria-pressed={decision === cle}
              onClick={() => setDecision(decision === cle ? null : cle)}
              className={`min-h-11 px-2 rounded-champ border text-sm font-bold transition-colors cursor-pointer focus-visible:ring-offset-2 ${ANNEAU} ${
                decision === cle ? actif : 'bg-surface border-champ text-encre hover:border-teal'
              }`}
            >
              {t(cle)}
            </button>
          ))}
        </div>
        <p className="mt-2.5 px-3 py-2.5 min-h-14 rounded-champ border border-ligne bg-surface text-sm text-discret">{t('parcoursRaisons')}</p>
      </div>
      <p className="mt-3 text-sm text-discret">{t('parcoursExemple')}</p>
    </>
  );
};

/** Étape 3 : les avis du métier, par date limite. */
const EtapePreparer: React.FC<{ avis: AvisAccueil[] }> = ({ avis }) => {
  const { t, langue } = useLangue();
  const montant = useMontant();
  const tries = avis
    .map((a) => ({ a, jours: Math.max(0, joursRestantsDouala(a.dateLimite) ?? 0) }))
    .sort((x, y) => new Date(x.a.dateLimite).getTime() - new Date(y.a.dateLimite).getTime());

  return (
    <ul className="list-none p-0 m-0">
      {tries.map(({ a, jours }, i) => (
        <li key={a.id} className={`grid grid-cols-[5.75rem_minmax(0,1fr)] gap-3 sm:gap-3.5 py-3 border-t border-ligne ${i > 2 ? 'max-sm:hidden' : ''}`}>
          <div className={`self-start rounded-champ px-1 py-2 text-center ${jours <= 7 ? 'bg-amber-100 text-amber-900' : 'bg-ok-fond text-teal'}`}>
            {/* Le calendrier de l'espace client signale aussi les échéances à 7 jours ou moins */}
            <span className="block font-titre font-extrabold text-[0.9375rem] leading-tight">{formatterDateLimite(a.dateLimite, langue)}</span>
            <span className="block text-[0.8125rem] font-semibold">{t(jours === 1 ? 'jourRestant' : 'joursRestants', { n: jours })}</span>
          </div>
          <div className="min-w-0">
            <h3 title={a.titreOfficiel} className="font-titre font-bold text-[0.9375rem] leading-snug text-encre text-pretty">{a.titre}</h3>
            <div className="mt-1 flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-[0.8125rem] text-discret">
              <span>{[a.autorite, a.region].filter(Boolean).join(' · ')}</span>
              <span className="font-semibold text-encre">{montant(a.montantFcfa)}</span>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
};

/** Parcours « de l'avis au dossier » : quatre étapes, un seul écran à la fois, avec des données réelles. */
export const ParcoursAccueil: React.FC<ParcoursAccueilProps> = ({
  donnees, etat, metier, onMetier, exemple, onOpenExempleAlerte, metierExemple
}) => {
  const { t, langue } = useLangue();
  const montant = useMontant();
  const [etape, setEtape] = useState(0);
  const onglets = useRef<(HTMLButtonElement | null)[]>([]);

  const choix = donnees?.metiers.find((m) => m.code === metier) || null;
  const attributions = choix?.attributions || [];

  const auClavier = (e: React.KeyboardEvent) => {
    const cible = { ArrowRight: (etape + 1) % 4, ArrowLeft: (etape + 3) % 4, Home: 0, End: 3 }[e.key];
    if (cible === undefined) return;
    e.preventDefault();
    setEtape(cible);
    onglets.current[cible]?.focus();
  };

  // Étapes 2 à 4 : sans avis réel, le message le dit simplement
  const attente = etat === 'chargement'
    ? t('avisChargement')
    : etat === 'indisponible' ? t('avisIndisponibles') : t('avisAucunMetier');
  const message = <p className="py-4 text-sm text-discret">{attente}</p>;

  return (
    <div>
      <div className="rounded-carte border border-ligne bg-surface overflow-hidden">
        <div role="tablist" aria-label={t('parcoursTitre')} className="grid grid-cols-4 bg-onglets">
          {ETAPES.map((cle, i) => {
            const actif = i === etape;
            return (
              <button
                key={cle}
                ref={(el) => { onglets.current[i] = el; }}
                type="button"
                role="tab"
                id={`etape-${i + 1}`}
                aria-controls="panneau-parcours"
                aria-selected={actif}
                tabIndex={actif ? 0 : -1}
                onClick={() => setEtape(i)}
                onKeyDown={auClavier}
                className={`min-h-16 sm:min-h-14 px-0.5 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 border-b font-titre font-bold text-[0.8125rem] sm:text-base transition-colors cursor-pointer focus-visible:ring-inset ${ANNEAU} ${
                  i < 3 ? 'border-r' : ''
                } ${actif ? 'bg-surface text-teal border-r-ligne border-b-transparent' : 'text-slate-600 border-ligne hover:text-encre'}`}
              >
                <span
                  aria-hidden="true"
                  className={`w-6 h-6 rounded-full font-corps text-[0.8125rem] flex items-center justify-center shrink-0 ${actif ? 'bg-teal text-white' : 'bg-surface text-teal'}`}
                >
                  {i + 1}
                </span>
                {t(cle)}
              </button>
            );
          })}
        </div>

        <div role="tabpanel" id="panneau-parcours" aria-labelledby={`etape-${etape + 1}`} className="p-3.5 sm:p-5 lg:min-h-[35rem]">
          {/* Le métier vaut pour les quatre étapes */}
          <div role="group" aria-label={t('metierQuestion')} className="flex flex-wrap gap-1.5">
            {ORDRE_METIERS.map((code) => {
              const total = donnees?.metiers.find((m) => m.code === code)?.total;
              return (
                <button
                  key={code}
                  type="button"
                  aria-pressed={code === metier}
                  onClick={() => onMetier(code)}
                  className={`min-h-11 px-2 rounded-champ border text-[0.8125rem] font-semibold transition-colors cursor-pointer focus-visible:ring-offset-2 ${ANNEAU} ${
                    code === metier ? 'bg-teal border-teal text-white' : 'bg-surface border-ligne text-encre hover:border-teal'
                  }`}
                >
                  {t(LIBELLES_METIER[code])}
                  {typeof total === 'number' && <span className="tabular-nums"> {total}</span>}
                </button>
              );
            })}
          </div>

          <h2 className="mt-4 mb-3 font-titre font-bold text-base sm:text-lg leading-snug text-encre text-pretty">
            {PHRASES_PARCOURS[langue][metier][etape]}
          </h2>

          {etape === 0 && (
            <AvisParMetier
              donnees={donnees}
              etat={etat}
              metier={metier}
              onOpenExempleAlerte={onOpenExempleAlerte}
              metierExemple={metierExemple}
            />
          )}

          {etape === 1 && (exemple
            ? <EtapeDecider key={exemple.avis.id} avis={exemple.avis} metier={exemple.metier} />
            : message)}

          {etape === 2 && (
            <>
              {choix && choix.avis.length > 0 ? <EtapePreparer avis={choix.avis} /> : message}
              <Bientot>{t('parcoursBientotDao')}</Bientot>
            </>
          )}

          {etape === 3 && (
            <>
              {etat !== 'pret' ? message : (
                <>
                  <h3 className="font-titre font-bold text-base text-encre">{t('attribuesTitre')}</h3>
                  {attributions.length === 0 && <p className="py-4 text-sm text-discret">{t('attribuesAucun')}</p>}
                  <ul className="list-none p-0 mt-2 mb-0">
                    {attributions.map((a) => (
                      <li key={a.id} className="py-3 border-t border-ligne">
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[0.8125rem] font-semibold">
                          <SourceAvis source={a.source} international={a.international} />
                          <span className="text-encre">{t('attribuePublie', { date: formaterDateDouala(a.datePublication, langue) })}</span>
                        </div>
                        <h4 title={a.titreOfficiel} className="mt-1 font-titre font-bold text-[0.9375rem] leading-snug text-encre text-pretty">{a.titre}</h4>
                        <div className="mt-1 flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-[0.8125rem] text-discret">
                          <span>{a.autorite}</span>
                          <span className="font-semibold text-encre">{montant(a.montantFcfa)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                  {attributions.length > 0 && <p className="mt-2 text-sm text-discret">{t('parcoursTitulaire')}</p>}
                </>
              )}
              <Bientot>{t('parcoursBientotPartenaire')}</Bientot>
            </>
          )}
        </div>
      </div>
      <p className="mt-3 text-sm text-discret">{t('parcoursInclus')}</p>
    </div>
  );
};
