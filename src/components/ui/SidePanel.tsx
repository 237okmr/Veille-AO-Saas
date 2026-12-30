import React, { useEffect, useRef, useState } from 'react';

interface SidePanelProps {
  onClose: () => void;
  header: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Panneau de détail : plein écran glissant du bas sur mobile (<768px), panneau
 * latéral fixe de 480px sur PC/tablette (sticky, à côté de la liste plutôt
 * qu'en recouvrement, pour que la liste reste utilisable derrière).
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
      className={`fixed inset-0 z-50 md:static md:z-auto md:w-[480px] md:shrink-0 md:sticky md:top-4 md:self-start md:max-h-[calc(100vh-2rem)]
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
