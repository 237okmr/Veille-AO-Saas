import React from 'react';
import { Sparkles } from 'lucide-react';
import { niveauScore, formaterScore, LABEL_NIVEAU_SCORE } from '../../utils/score';

interface ScoreBadgeProps {
  score?: number;
  className?: string;
}

const STYLES_PAR_NIVEAU: Record<string, string> = {
  fort: 'bg-ok-fond text-ok border-ok/30',
  moyen: 'bg-amber-50 text-amber-800 border-amber-200',
  faible: 'bg-slate-100 text-slate-600 border-slate-200'
};

/**
 * Badge de score de pertinence : affiche la note sur 5 ET un niveau en mots
 * (Fort / Moyen / Faible) pour être compris sans réfléchir au chiffre.
 */
export const ScoreBadge: React.FC<ScoreBadgeProps> = ({ score = 0, className = '' }) => {
  const niveau = niveauScore(score);

  return (
    <span
      title="Score de pertinence : correspondance calculée entre cet avis et votre profil d'entreprise"
      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold font-mono border whitespace-nowrap ${STYLES_PAR_NIVEAU[niveau]} ${className}`}
    >
      <Sparkles className="w-3.5 h-3.5" />
      <span>{formaterScore(score)} · {LABEL_NIVEAU_SCORE[niveau]}</span>
    </span>
  );
};
