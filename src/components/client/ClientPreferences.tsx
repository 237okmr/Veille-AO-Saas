import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { lireAdresses } from '../../utils/profilCriteres';
import { Mail, Clock, Gauge, ListOrdered, Bell, ArrowRight } from 'lucide-react';

interface ClientPreferencesProps {
  onNavigate: (view: string) => void;
}

/**
 * Page d'information : elle décrit l'envoi tel qu'il fonctionne réellement (un e-mail le matin).
 * Les réglages de PREFERENCES_CLIENT (canal, fréquence, heure, langue) ne sont lus par aucun
 * script d'envoi : ne pas les proposer ici tant que ce n'est pas le cas.
 */
export const ClientPreferences: React.FC<ClientPreferencesProps> = ({ onNavigate }) => {
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [seuil, setSeuil] = useState<number | null>(null);

  useEffect(() => {
    let actif = true;
    api
      .getClientProfile()
      .then((res) => {
        if (!actif || !res.donnees) return;
        setEmail(res.donnees.emailDestinataire || '');
        const n = Number(res.donnees.seuilScore);
        setSeuil(n > 0 ? n : null);
      })
      .catch(() => {
        // Profil indisponible : la page reste lisible, sans valeur personnelle.
      })
      .finally(() => {
        if (actif) setLoading(false);
      });
    return () => {
      actif = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="p-6 space-y-4 max-w-3xl mx-auto animate-pulse">
        <div className="h-64 rounded-2xl bg-slate-200" />
      </div>
    );
  }

  const adresses = lireAdresses(email);
  const lignes = [
    {
      icone: Mail,
      titre: adresses.length > 1 ? 'Adresses de réception' : 'Adresse de réception',
      texte: email ? <span className="font-semibold break-words">{adresses.join(', ')}</span> : 'Indiquée dans votre profil entreprise.'
    },
    {
      icone: Clock,
      titre: 'Heure d’envoi',
      texte: 'Une fois par jour, le matin vers 7 h 30 (heure du Cameroun). S’il n’y a aucun nouvel avis pour vous, aucun e-mail ne part.'
    },
    {
      icone: Gauge,
      titre: 'Avis retenus',
      texte: seuil
        ? `Ceux dont la note de pertinence atteint au moins ${seuil.toLocaleString('fr-FR')} sur 5.`
        : 'Ceux dont la note de pertinence atteint le minimum fixé pour votre entreprise.'
    },
    {
      icone: ListOrdered,
      titre: 'Contenu',
      texte: 'Quinze avis au maximum par e-mail, les plus urgents en premier. Les autres sont reportés au prochain envoi.'
    }
  ];

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-3xl mx-auto">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900">Mes alertes par e-mail</h2>
        <p className="text-sm text-slate-600 mt-1">Comment et quand vous recevez vos nouveaux avis.</p>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white shadow-xs divide-y divide-slate-100">
        {lignes.map(({ icone: Icone, titre, texte }) => (
          <div key={titre} className="p-4 flex items-start gap-3">
            <Icone className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900">{titre}</h3>
              <p className="text-sm text-slate-600 mt-0.5">{texte}</p>
            </div>
          </div>
        ))}
        <div className="p-4">
          <button
            type="button"
            onClick={() => onNavigate('client-profile')}
            className="inline-flex items-center gap-2 py-2.5 px-4 rounded-xl text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 transition-colors cursor-pointer"
          >
            {adresses.length > 1 ? 'Modifier la note minimale' : 'Modifier l’adresse ou la note minimale'}
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs flex items-start gap-3">
        <Bell className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" aria-hidden="true" />
        <p className="text-sm text-slate-600">
          Tous vos avis restent aussi consultables à tout moment dans « Mes alertes AO ». Pour suspendre les
          e-mails, répondez simplement à l’un d’eux : l’équipe Market Advisor CM s’en charge.
        </p>
      </div>
    </div>
  );
};
