import React from 'react';
import { Mail } from 'lucide-react';
import { useLangue } from '../../context/LangueContext';
import { CleAccueil, formatterDateLimite, formatterMontant } from '../../i18n/accueil';
import { formaterDateDouala, joursRestantsDouala } from '../../utils/dates';
import type { DonneesAccueil, MetierAccueil } from '../../utils/accueilAvis';

export const LIBELLES_METIER: Record<MetierAccueil, CleAccueil> = {
  TOUS: 'filtreTous',
  BTP: 'metierBtp',
  ETUDES: 'metierEtudes',
  FOURNITURES: 'metierFournitures',
  INFORMATIQUE: 'metierInformatique',
  SANTE: 'metierSante'
};

export type EtatAccueil = 'chargement' | 'pret' | 'indisponible';

interface AvisParMetierProps {
  donnees: DonneesAccueil | null;
  etat: EtatAccueil;
  metier: MetierAccueil;
  /** Absent tant qu'aucun avis réel ne peut servir d'exemple : le bouton est alors masqué. */
  onOpenExempleAlerte?: () => void;
  /** Nom du métier illustré par l'exemple, absent si « Tous ». */
  metierExemple?: string;
}

/** Montant court dans la langue affichée (« 398 M FCFA »), ou « Montant non communiqué ». */
export function useMontant(): (n: number | null) => string {
  const { t, langue } = useLangue();
  return (n) => {
    if (n === null) return t('montantNonCommunique');
    if (n < 1_000_000) return `${n.toLocaleString(langue === 'fr' ? 'fr-FR' : 'en-GB')}\u00A0FCFA`;
    return n >= 1_000_000_000
      ? formatterMontant(Number((n / 1_000_000_000).toFixed(2)), 'Md', langue)
      : formatterMontant(Math.round(n / 1_000_000), 'M', langue);
  };
}

/** Nom de la source, avec sa pastille nationale ou internationale. */
export const SourceAvis: React.FC<{ source: string; international: boolean }> = ({ source, international }) => {
  const { t } = useLangue();
  return (
    <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-semibold text-slate-700 whitespace-nowrap">
      <span aria-hidden="true" className={`w-2 h-2 rounded-full shrink-0 ${international ? 'bg-cyan' : 'bg-blip-national'}`} />
      {source === 'Union européenne' ? t('sourceUe') : source}
      <span className="sr-only">({t(international ? 'filtreInternational' : 'filtreNational')})</span>
    </span>
  );
};

/** Étape « Repérer » : avis réels ouverts du métier, exemple d'alerte et nombre d'avis par source. */
export const AvisParMetier: React.FC<AvisParMetierProps> = ({ donnees, etat, metier, onOpenExempleAlerte, metierExemple }) => {
  const { t, langue } = useLangue();
  // Aucun avis inventé : sans données réelles, le bloc le dit simplement
  if (etat === 'indisponible') {
    return (
      <p className="py-4 text-sm text-discret">{t('avisIndisponibles')}</p>
    );
  }

  const choix = donnees?.metiers.find((m) => m.code === metier) || null;
  const nomSource = (source: string) => (source === 'Union européenne' ? t('sourceUe') : source);

  const montant = useMontant();

  const delai = (date: string) => {
    const jours = joursRestantsDouala(date) ?? 0;
    return jours === 1 ? t('jourSingulier', { n: 1 }) : t('jourPluriel', { n: Math.max(0, jours) });
  };

  const titreListe = () => {
    if (!choix) return '';
    if (choix.total === null) return t('avisRecents');
    const base = t(choix.total > 1 ? 'avisOuverts' : 'avisOuvert', { n: choix.total });
    const inter = choix.internationaux || 0;
    if (choix.total === 0) return base;
    return `${base}, ${inter === 0 ? t('dontAucunInter') : t(inter === 1 ? 'dontUnInter' : 'dontInter', { n: inter })}`;
  };

  return (
    <div className="flex flex-col gap-4 sm:gap-5" aria-busy={etat === 'chargement'}>
      {/* Avis ouverts du métier choisi */}
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 min-h-6">
          <h3 aria-live="polite" className="font-titre font-bold text-base text-encre leading-snug">
            {etat === 'chargement' ? t('avisChargement') : titreListe()}
          </h3>
          {donnees?.derniereCollecte && (
            <p className="text-[0.8125rem] text-discret">
              {t('releveDu', { date: formaterDateDouala(donnees.derniereCollecte, langue) })}
            </p>
          )}
        </div>

        <div className="mt-2 border-y border-ligne">
          {etat === 'chargement' && [0, 1, 2, 3].map((i) => (
            <div key={i} aria-hidden="true" className={`py-3.5 border-t border-ligne first:border-t-0 space-y-2 motion-safe:animate-pulse ${i > 2 ? 'hidden sm:block' : ''}`}>
              <div className="h-4 w-24 rounded bg-slate-200" />
              <div className="h-5 w-4/5 rounded bg-slate-200" />
              <div className="h-4 w-2/5 rounded bg-slate-200" />
            </div>
          ))}

          {choix && choix.avis.length === 0 && (
            <p className="py-5 text-sm text-discret">{t('avisAucunMetier')}</p>
          )}

          {choix && choix.avis.length > 0 && (
            <ul className="list-none p-0 m-0">
              {choix.avis.map((a, i) => (
                <li
                  key={a.id}
                  // Sur téléphone, 3 avis suffisent : le formulaire remonte d'autant
                  className={`py-3.5 border-t border-ligne first:border-t-0 ${i > 2 ? 'hidden sm:block' : ''}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[0.8125rem] font-semibold">
                    <SourceAvis source={a.source} international={a.international} />
                    <span className="text-encre whitespace-nowrap">
                      {formatterDateLimite(a.dateLimite, langue)} · {delai(a.dateLimite)}
                    </span>
                  </div>
                  <h4 title={a.titreOfficiel} className="mt-1 font-titre font-bold text-[0.9375rem] leading-snug text-encre text-pretty">
                    {a.titre}
                  </h4>
                  <div className="mt-1 flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-[0.8125rem] text-discret">
                    <span>{[a.autorite, a.region].filter(Boolean).join(' · ')}</span>
                    <span className="font-semibold text-encre">{montant(a.montantFcfa)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <p className="text-sm text-discret leading-relaxed">{t('parcoursProfil')}</p>

      {onOpenExempleAlerte && (
        <button
          type="button"
          onClick={onOpenExempleAlerte}
          className="self-stretch sm:self-start h-11 px-5 rounded-champ border border-champ bg-surface hover:border-teal text-encre font-semibold text-sm flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-focus focus-visible:ring-offset-2 cursor-pointer"
        >
          <Mail className="w-4 h-4 text-teal" aria-hidden="true" />
          <span>{metierExemple ? t('ctaExempleMetier', { metier: metierExemple }) : t('ctaExempleAlerte')}</span>
        </button>
      )}

      {/* Nombre réel d'avis ouverts par source */}
      {donnees && donnees.sources.length > 0 && (
        <p className="text-sm text-discret leading-relaxed">
          {t('avisParSource')}{' '}
          {donnees.sources.map((s, i) => (
            <React.Fragment key={s.source}>
              {i > 0 && ', '}
              <strong className="font-semibold text-encre whitespace-nowrap">{nomSource(s.source)} {s.nombre}</strong>
            </React.Fragment>
          ))}
          . {t('titresLangue')}
        </p>
      )}
    </div>
  );
};
