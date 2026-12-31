import React from 'react';
import { CleAccueil } from '../../i18n/accueil';
import { useLangue } from '../../context/LangueContext';

const ETAPES: CleAccueil[] = ['suite1', 'suite2', 'suite3'];

/** Ce qui suit l'envoi du formulaire pilote : même parcours que SaaS_24 et SaaS_25 (Apps Script). */
export const EtapesCommentCaMarche: React.FC = () => {
  const { t } = useLangue();

  return (
    <div className="mt-5 pt-5 border-t border-ligne">
      <h3 className="font-titre font-bold text-[0.9375rem] text-encre">{t('suiteTitre')}</h3>
      <ol className="mt-3 space-y-2.5 list-none p-0">
        {ETAPES.map((cle, i) => (
          <li key={cle} className="flex items-start gap-2.5 text-sm text-slate-700 leading-relaxed">
            <span
              aria-hidden="true"
              className="w-6 h-6 rounded-full bg-ok-fond text-teal text-xs font-bold flex items-center justify-center shrink-0"
            >
              {i + 1}
            </span>
            <span>{t(cle)}</span>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-[0.8125rem] text-discret leading-relaxed">{t('suitePlaces')}</p>
    </div>
  );
};
