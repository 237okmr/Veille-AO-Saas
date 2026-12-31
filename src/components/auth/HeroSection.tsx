import React from 'react';
import { ArrowRight } from 'lucide-react';
import { useLangue } from '../../context/LangueContext';

interface HeroSectionProps {
  onCtaPilote: () => void;
}

/** Promesse de l'accueil. Le bouton n'existe que sur téléphone : sur ordinateur, le formulaire est déjà visible à droite. */
export const HeroSection: React.FC<HeroSectionProps> = ({ onCtaPilote }) => {
  const { t } = useLangue();

  return (
    <div className="w-full">
      <h1 className="font-titre font-extrabold text-[1.75rem] sm:text-4xl xl:text-[2.5rem] leading-[1.15] tracking-tight text-encre text-balance">
        {t('heroTitre')}
      </h1>
      <p className="mt-3 text-sm sm:text-base text-discret leading-relaxed max-w-[60ch]">
        {t('heroSousTitre')}
      </p>
      <button
        type="button"
        onClick={onCtaPilote}
        className="lg:hidden mt-5 w-full sm:w-auto h-12 px-6 rounded-champ bg-cta hover:bg-cta-survol active:opacity-95 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-focus focus-visible:ring-offset-2 cursor-pointer"
      >
        <span>{t('ctaPilote')}</span>
        <ArrowRight className="w-4 h-4" />
      </button>
    </div>
  );
};
