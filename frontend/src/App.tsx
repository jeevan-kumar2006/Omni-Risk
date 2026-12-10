import { AuthProvider, useAuth } from './context/AuthContext';
import { AdminPortal } from './pages/AdminPortal';
import { LoginPage } from './pages/LoginPage';
import { UnderwriterWorkbench } from './pages/UnderwriterWorkbench';

function AppRouter() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0B0B0D] text-[#A1A1AA] flex items-center justify-center text-sm font-mono">
        <div className="flex items-center gap-3 px-4 py-2.5 rounded-xl bg-[#141418] border border-[#26262C]">
          <span className="w-2.5 h-2.5 rounded-full bg-[#E84C3D] animate-pulse" />
          Initializing Omni Risk Workbench...
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  if (user.role === 'ADMIN') {
    return <AdminPortal />;
  }

  return <UnderwriterWorkbench />;
}

export default function App() {
  return (
    <AuthProvider>
      <AppRouter />
    </AuthProvider>
  );
}
