import React from 'react';
import { libelleSource, origineSource } from '../../utils/sources';

/** Source d'un avis : point vert = nationale, point bleu = internationale (mêmes couleurs que le radar). */
export const SourceBadge: React.FC<{ source?: string | null }> = ({ source }) => {
  const origine = origineSource(source);
  if (!origine) return null;
  const international = origine === 'INTERNATIONAL';

  return (
    <span
      title={`Source ${international ? 'internationale' : 'nationale'} : ${source}`}
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-pilule text-xs font-semibold whitespace-nowrap ${
        international ? 'bg-sky-50 text-sky-800' : 'bg-teal-50 text-teal-800'
      }`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${international ? 'bg-sky-500' : 'bg-teal-600'}`} aria-hidden="true" />
      {libelleSource(source)}
      <span className="sr-only">{international ? ' (source internationale)' : ' (source nationale)'}</span>
    </span>
  );
};
