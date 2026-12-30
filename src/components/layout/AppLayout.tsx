import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Header } from './Header';
import { Sidebar } from './Sidebar';
import { ClientDashboard } from '../client/ClientDashboard';
import { ClientAlerts } from '../client/ClientAlerts';
import { ClientProfile } from '../client/ClientProfile';
import { ClientCoffreFort } from '../client/ClientCoffreFort';
import { ClientPreferences } from '../client/ClientPreferences';
import { ClientDeadlines } from '../client/ClientDeadlines';
import { ClientAccount } from '../client/ClientAccount';
import { BandeauxCompte } from '../client/BandeauxCompte';
import { MODULES_ADMIN, moduleAdminParChemin, moduleAdminParId, roleAutorise } from '../../admin/modules';
import { DiagnosticPage } from '../diagnostic/DiagnosticPage';
import { ApiConfigModal } from '../common/ApiConfigModal';
import { LogoMarketAdvisor } from '../brand/LogoMarketAdvisor';
import { api } from '../../services/api';
import { Menu } from 'lucide-react';

// Vue admin correspondant à une adresse ; une adresse inconnue retombe sur le tableau de bord.
const vueAdminDepuisChemin = (chemin: string): string =>
  moduleAdminParChemin(chemin)?.id ?? 'admin-dashboard';

export const AppLayout: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const [currentView, setCurrentView] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const p = window.location.pathname;
      if (p === '/diagnostic') return isAdmin ? 'diagnostic' : 'client-dashboard';
      if (p === '/admin' || p.startsWith('/admin/')) return vueAdminDepuisChemin(p);
      if (p === '/client') return 'client-dashboard';
    }
    return isAdmin ? 'admin-dashboard' : 'client-dashboard';
  });
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [apiConfigOpen, setApiConfigOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  // Sync default view when user role changes or prevent non-admin from accessing diagnostic/admin views
  useEffect(() => {
    if (isAdmin && currentView.startsWith('client-')) {
      setCurrentView('admin-dashboard');
    } else if (!isAdmin && (currentView.startsWith('admin-') || currentView === 'diagnostic')) {
      setCurrentView('client-dashboard');
      if (typeof window !== 'undefined' && window.location.pathname === '/diagnostic') {
        window.history.replaceState({}, '', '/client');
      }
    }
  }, [isAdmin, currentView]);

  useEffect(() => {
    const handlePop = () => {
      const p = window.location.pathname;
      if (p === '/diagnostic') setCurrentView(isAdmin ? 'diagnostic' : 'client-dashboard');
      else if (p === '/admin' || p.startsWith('/admin/')) setCurrentView(vueAdminDepuisChemin(p));
      else if (p === '/client') setCurrentView('client-dashboard');
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, [isAdmin]);

  const handleNavigate = (view: string) => {
    if (view === 'diagnostic' && !isAdmin) {
      setCurrentView('client-dashboard');
      window.history.pushState({}, '', '/client');
      return;
    }
    setCurrentView(view);
    const moduleAdmin = moduleAdminParId(view);
    if (moduleAdmin) {
      if (window.location.pathname !== moduleAdmin.chemin) {
        window.history.pushState({}, '', moduleAdmin.chemin);
      }
    } else if (view === 'client-dashboard') {
      window.history.pushState({}, '', '/client');
    } else if (view === 'diagnostic') {
      window.history.pushState({}, '', '/diagnostic');
    }
  };

  useEffect(() => {
    if (!isAdmin) {
      api.getAlertCounts().then((res) => {
        if (res.donnees) {
          setUnreadCount(res.donnees.nonLues || 0);
        }
      }).catch(() => {});
    }
  }, [isAdmin, currentView]);

  const renderCurrentView = () => {
    switch (currentView) {
      // Client Space
      case 'client-dashboard':
        return <ClientDashboard onNavigate={handleNavigate} />;
      case 'client-alerts':
        return <ClientAlerts onNavigate={handleNavigate} />;
      case 'client-profile':
        return <ClientProfile />;
      case 'client-coffre-fort':
        return <ClientCoffreFort />;
      case 'client-preferences':
        return <ClientPreferences onNavigate={handleNavigate} />;
      case 'client-deadlines':
        return <ClientDeadlines onNavigate={handleNavigate} />;
      case 'client-account':
        return <ClientAccount />;

      // Admin Space : tout vient du manifeste (src/admin/modules.tsx)
      case 'diagnostic':
        return isAdmin ? (
          <DiagnosticPage onBack={() => handleNavigate('admin-dashboard')} />
        ) : (
          <ClientDashboard onNavigate={handleNavigate} />
        );

      default: {
        if (isAdmin) {
          const m = moduleAdminParId(currentView) ?? MODULES_ADMIN[0];
          if (roleAutorise(user?.role, m.roleMin)) return m.rendu({ onNavigate: handleNavigate });
          return MODULES_ADMIN[0].rendu({ onNavigate: handleNavigate });
        }
        return <ClientDashboard onNavigate={handleNavigate} />;
      }
    }
  };

  return (
    <div className="min-h-screen bg-page text-encre flex flex-col">
      {/* 4px Cameroon Flag Top Strip (3 thirds) */}
      <div className="h-1 w-full flex shrink-0" role="presentation" aria-hidden="true">
        <div className="w-1/3 h-full bg-[#007A5E]" />
        <div className="w-1/3 h-full bg-[#CE1126]" />
        <div className="w-1/3 h-full bg-[#FCD116]" />
      </div>

      <div className="flex-1 flex flex-col lg:flex-row min-w-0">
        {/* Sidebar Navigation */}
        <Sidebar
          currentView={currentView}
          onNavigate={handleNavigate}
          isOpen={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          unreadCount={unreadCount}
        />

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Top Header */}
          <Header
            currentView={currentView}
            onNavigate={handleNavigate}
            onOpenApiConfig={() => setApiConfigOpen(true)}
            unreadAlertsCount={unreadCount}
          />

          {/* Mobile Header Bar */}
          <div className="lg:hidden flex items-center gap-3 px-4 h-14 border-b border-ligne bg-page">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Ouvrir le menu de navigation"
              aria-expanded={sidebarOpen}
              className="w-11 h-11 flex items-center justify-center rounded-champ hover:bg-onglets text-encre cursor-pointer"
            >
              <Menu className="w-5 h-5 text-encre" />
            </button>
            <LogoMarketAdvisor taille="sm" />
          </div>

          {/* Page View Viewport */}
          <main className="flex-1 overflow-y-auto pb-16">
            {!isAdmin && <BandeauxCompte vue={currentView} onNavigate={handleNavigate} />}
            {renderCurrentView()}
          </main>
        </div>
      </div>

      {/* API Config Modal */}
      {apiConfigOpen && <ApiConfigModal onClose={() => setApiConfigOpen(false)} />}
    </div>
  );
};
