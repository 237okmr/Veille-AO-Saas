import React, { useEffect, useRef } from 'react';
import { X, CheckCircle2, Mail, ArrowRight } from 'lucide-react';
import { useLangue } from '../../context/LangueContext';
import type { AvisAccueil } from '../../utils/accueilAvis';
import { formaterDateHeureDouala, joursRestantsDouala } from '../../utils/dates';

interface ModalExempleAlerteProps {
  /** Avis réel et ouvert, tiré de la liste de l'accueil. */
  avis: AvisAccueil;
  /** Nom du métier choisi, absent si « Tous ». */
  metier?: string;
  onClose: () => void;
  onCtaPilote: () => void;
}

export const ModalExempleAlerte: React.FC<ModalExempleAlerteProps> = ({ avis, metier, onClose, onCtaPilote }) => {
  const { langue, t } = useLangue();
  const modalRef = useRef<HTMLDivElement>(null);

  // Échap ferme la fenêtre ; Tab reste à l'intérieur ; le focus revient au bouton d'origine
  useEffect(() => {
    const origine = document.activeElement as HTMLElement | null;
    const boutons = () => Array.from(modalRef.current?.querySelectorAll<HTMLElement>('button') || []);
    boutons()[0]?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key !== 'Tab') return;
      const liste = boutons();
      const bord = e.shiftKey ? liste[0] : liste[liste.length - 1];
      if (document.activeElement === bord) {
        e.preventDefault();
        (e.shiftKey ? liste[liste.length - 1] : liste[0])?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      origine?.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const jours = joursRestantsDouala(avis.dateLimite) ?? 0;
  const delai = t(jours === 1 ? 'jourSingulier' : 'jourPluriel', { n: jours });
  const montant =
    avis.montantFcfa !== null
      ? `${new Intl.NumberFormat(langue === 'fr' ? 'fr-FR' : 'en-GB').format(avis.montantFcfa)}\u00A0FCFA`
      : t('montantNonCommunique');

  const lignes: [string, string][] = [
    [t('alerteScore'), t('alerteScoreTexte')],
    [t('alerteAutorite'), avis.autorite || '—'],
    ...(avis.region ? [[t('alerteRegion'), avis.region] as [string, string]] : []),
    [t('alerteMontant'), montant],
    [t('alerteDateLimite'), `${formaterDateHeureDouala(avis.dateLimite, langue)} · ${delai}`]
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-alerte-titre"
    >
      <div
        ref={modalRef}
        className="w-full max-w-[560px] bg-surface rounded-carte border border-ligne shadow-hud p-5 sm:p-6 text-encre flex flex-col max-h-[90vh]"
      >
        <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-ligne shrink-0">
          <h2 id="modal-alerte-titre" className="flex items-center gap-2 text-sm sm:text-base font-bold font-titre">
            <Mail className="w-4 h-4 text-teal shrink-0" aria-hidden="true" />
            {metier ? t('alerteTitreMetier', { metier }) : t('alerteTitre')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('fermer')}
            className="w-10 h-10 -mr-2 flex items-center justify-center rounded-lg text-discret hover:text-encre hover:bg-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-focus cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto py-4 pr-2 space-y-4">
          <p className="text-xs text-discret">
            {t('alerteSujetLibelle')} <span className="font-semibold text-encre">{t('alerteSujet')}</span>
          </p>

          <h3 className="font-titre font-bold text-sm sm:text-[0.95rem] leading-snug line-clamp-4">{avis.titre}</h3>

          <dl className="text-xs sm:text-[0.8125rem]">
            {lignes.map(([libelle, valeur]) => (
              <div key={libelle} className="flex justify-between gap-4 py-2 border-b border-ligne/60">
                <dt className="text-discret shrink-0">{libelle}</dt>
                <dd className="font-semibold text-right">{valeur}</dd>
              </div>
            ))}
          </dl>

          <div className="p-3.5 rounded-champ bg-ok-fond text-ok text-xs leading-relaxed">
            <p className="font-bold flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              {t('alertePourquoi')}
            </p>
            <p className="mt-1">
              {metier && `${t('alertePourquoiMetier', { metier })} `}
              {t('alertePourquoiTexte')}
            </p>
          </div>

          <p className="text-[0.6875rem] text-discret">{t('alerteNote')}</p>
        </div>

        <button
          type="button"
          onClick={onCtaPilote}
          className="w-full h-12 shrink-0 flex items-center justify-center gap-2 rounded-champ bg-cta hover:bg-cta-survol text-white font-semibold text-sm transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-focus focus-visible:ring-offset-2 cursor-pointer"
        >
          <span>{t('ctaPilote')}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
