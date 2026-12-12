import { Suspense, lazy, useEffect, useState } from 'react';
import { getStoredToken } from './api/client';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';

// The dashboards are split into their own bundles so the public landing page stays light.
const AdminPortal = lazy(() => import('./pages/AdminPortal').then((m) => ({ default: m.AdminPortal })));
const UnderwriterWorkbench = lazy(() =>
  import('./pages/UnderwriterWorkbench').then((m) => ({ default: m.UnderwriterWorkbench }))
);

type AuthView = 'landing' | 'login';

function LoadingScreen() {
  return (
    <div className="min-h-screen bg-[#0B0B0D] text-[#A1A1AA] flex items-center justify-center text-sm font-mono">
      <div className="flex items-center gap-3 px-4 py-2.5 rounded-xl bg-[#141418] border border-[#26262C]">
        <span className="w-2.5 h-2.5 rounded-full bg-[#E84C3D] animate-pulse" />
        Initializing Omni Risk Workbench...
      </div>
    </div>
  );
}

function AppRouter() {
  const { user, loading } = useAuth();
  const [authView, setAuthView] = useState<AuthView>('landing');

  // Signing out (or an expired session) always returns to the public landing page.
  useEffect(() => {
    if (!user) setAuthView('landing');
  }, [user]);

  // Only show the loader while a stored session is being verified; first-time visitors go straight to the landing page.
  if (loading && getStoredToken()) {
    return <LoadingScreen />;
  }

  if (!user) {
    return authView === 'login' ? (
      <LoginPage onBack={() => setAuthView('landing')} />
    ) : (
      <LandingPage onSignIn={() => setAuthView('login')} />
    );
  }

  return (
    <Suspense fallback={<LoadingScreen />}>{user.role === 'ADMIN' ? <AdminPortal /> : <UnderwriterWorkbench />}</Suspense>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppRouter />
    </AuthProvider>
  );
}
