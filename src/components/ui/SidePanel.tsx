import React, { useEffect, useRef, useState } from 'react';

interface SidePanelProps {
  onClose: () => void;
  header: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Panneau de détail : plein écran glissant du bas sur mobile (<768px), panneau
 * latéral fixe de 480px sur PC/tablette, ancré à l'écran (indépendant du
 * défilement de la liste) pour que son en-tête et sa barre d'action restent
 * toujours visibles.
 */
export const SidePanel: React.FC<SidePanelProps> = ({ onClose, header, footer, children }) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    const id = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [onClose]);

  return (
    <div
      ref={panelRef}
      className={`fixed inset-0 z-50 md:inset-auto md:top-[4.5rem] md:bottom-4 md:right-4 md:w-[480px]
        bg-white border border-slate-200 md:rounded-2xl shadow-2xl flex flex-col overflow-hidden
        transition-transform duration-300 ease-out
        ${entered ? 'translate-y-0 md:translate-x-0' : 'translate-y-full md:translate-x-full'}`}
    >
      <div className="shrink-0 border-b border-slate-200 bg-slate-50/70">{header}</div>
      <div className="flex-1 overflow-y-auto">{children}</div>
      {footer && <div className="shrink-0 border-t border-slate-200 bg-white">{footer}</div>}
    </div>
  );
};
