import { AuthProvider, useAuth } from './context/AuthContext';
import { AdminPortal } from './pages/AdminPortal';
import { LoginPage } from './pages/LoginPage';
import { UnderwriterWorkbench } from './pages/UnderwriterWorkbench';

function AppRouter() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-200 flex items-center justify-center text-sm">
        Initializing Omni Risk Workbench...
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
