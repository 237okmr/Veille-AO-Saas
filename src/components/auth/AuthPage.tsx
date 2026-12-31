import React, { useEffect, useState, useRef } from 'react';
import { useLangue } from '../../context/LangueContext';
import { api } from '../../services/api';
import { choisirExemple, DonneesAccueil, MetierAccueil } from '../../utils/accueilAvis';
import { RadarContainer } from '../radar/RadarContainer';
import { AccueilHeader } from './AccueilHeader';
import { EtatAccueil, LIBELLES_METIER } from './AvisParMetier';
import { HeroSection } from './HeroSection';
import { ModalExempleAlerte } from './ModalExempleAlerte';
import { ParcoursAccueil } from './ParcoursAccueil';
import { VoletDroit, OngletActif } from './VoletDroit';

export const AuthPage: React.FC = () => {
  const { t } = useLangue();

  // État onglet actif partagé ('pilote' | 'connexion') - Défaut : 'pilote' pour conversion
  const [ongletActif, setOngletActif] = useState<OngletActif>('pilote');

  // Avis réels ouverts, par métier et par source
  const [donnees, setDonnees] = useState<DonneesAccueil | null>(null);
  const [etat, setEtat] = useState<EtatAccueil>('chargement');

  useEffect(() => {
    let actif = true;
    api.getPublicAccueil()
      .then((res) => {
        if (!actif) return;
        setDonnees(res.donnees || null);
        setEtat(res.donnees ? 'pret' : 'indisponible');
      })
      .catch(() => { if (actif) setEtat('indisponible'); });
    return () => { actif = false; };
  }, []);

  const [exempleOuvert, setExempleOuvert] = useState(false);

  // Métier choisi dans la liste d'avis : il préremplit aussi le secteur du formulaire
  const [metier, setMetier] = useState<MetierAccueil>('TOUS');

  // Exemple d'alerte : un avis réel et ouvert du métier choisi, jamais un avis inventé
  const exemple = donnees ? choisirExemple(donnees, metier) : null;

  const firstInputRef = useRef<HTMLInputElement>(null);

  const handleCtaPilote = () => {
    setOngletActif('pilote');
    // Après bascule d'onglet : montre le haut du formulaire (conditions comprises), puis active le premier champ
    setTimeout(() => {
      document.getElementById('acces-pilote')?.scrollIntoView({ block: 'start' });
      firstInputRef.current?.focus({ preventScroll: true });
    }, 50);
  };

  const handleConnexion = () => {
    setOngletActif('connexion');
    // Sur téléphone le formulaire est plus bas : le focus l'amène à l'écran
    setTimeout(() => document.getElementById('tab-connexion')?.focus(), 50);
  };

  return (
    <div className="w-full min-h-screen bg-page font-corps text-encre flex flex-col">
      {/* 1. En-tête (4px drapeau + barre principale) */}
      <AccueilHeader onSelectConnexion={handleConnexion} />

      {/* 2. Grille responsive et fluide sans blocage vertical */}
      <main className="flex-1 w-full max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 lg:py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 xl:gap-12 items-start">
        {/* ==================================================================== */}
        {/* COLONNE GAUCHE (7 colonnes lg) : Promesse et avis ouverts            */}
        {/* ==================================================================== */}
        <section
          aria-label={t('zoneAvis')}
          className="lg:col-span-7 flex flex-col space-y-6 w-full"
        >
          {/* Promesse et boutons */}
          <HeroSection
            onCtaPilote={handleCtaPilote}
          />

          {/* Parcours en 4 étapes : avis réels, décision, échéances, marchés attribués */}
          <ParcoursAccueil
            donnees={donnees}
            etat={etat}
            metier={metier}
            onMetier={setMetier}
            exemple={exemple}
            onOpenExempleAlerte={exemple ? () => setExempleOuvert(true) : undefined}
            metierExemple={exemple && exemple.metier !== 'TOUS' ? t(LIBELLES_METIER[exemple.metier]) : undefined}
          />
        </section>

        {/* ==================================================================== */}
        {/* COLONNE DROITE (5 colonnes lg) : Espace utilisateur et pilote        */}
        {/* ==================================================================== */}
        <section
          aria-label={t('zoneAcces')}
          className="lg:col-span-5 w-full lg:pl-6 lg:border-l border-ligne flex flex-col"
        >
          <VoletDroit
            ongletActif={ongletActif}
            onSelectOnglet={setOngletActif}
            firstInputRef={firstInputRef}
            secteurPropose={metier === 'TOUS' ? '' : metier}
          />
        </section>

        {/* Radar des échéances, sous les avis et le formulaire */}
        <section aria-label={t('radarTitre')} className="lg:col-span-12 w-full pt-8 lg:pt-10 border-t border-ligne">
          <RadarContainer />
        </section>
      </main>

      {exempleOuvert && exemple && (
        <ModalExempleAlerte
          avis={exemple.avis}
          metier={exemple.metier === 'TOUS' ? undefined : t(LIBELLES_METIER[exemple.metier])}
          onClose={() => setExempleOuvert(false)}
          onCtaPilote={() => {
            setExempleOuvert(false);
            handleCtaPilote();
          }}
        />
      )}
    </div>
  );
};
