import { BrandName } from '../components/BrandName';
import React, { useEffect, useState } from 'react';
import { ShieldCheck, Lock, Mail, ArrowRight, ArrowLeft, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface LoginPageProps {
  /** Returns to the public landing page. */
  onBack?: () => void;
}

export function LoginPage({ onBack }: LoginPageProps) {
  const { login } = useAuth();
  const [email, setEmail] = useState('priya.underwriter@omnirisk.in');
  const [password, setPassword] = useState('Priya@OmniRisk2026');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Keep the page surface light (matching the landing page) while this screen is showing.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('light-surface');
    return () => root.classList.remove('light-surface');
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  const quickLogin = async (demoEmail: string, demoPass: string) => {
    setEmail(demoEmail);
    setPassword(demoPass);
    setError(null);
    setSubmitting(true);
    try {
      await login(demoEmail, demoPass);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 relative overflow-hidden text-slate-900">
      {/* Faint architectural grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'linear-gradient(rgba(148,163,184,0.18) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.18) 1px, transparent 1px)',
          backgroundSize: '56px 56px',
          maskImage: 'radial-gradient(ellipse 75% 70% at 50% 40%, black 25%, transparent 80%)',
          WebkitMaskImage: 'radial-gradient(ellipse 75% 70% at 50% 40%, black 25%, transparent 80%)',
        }}
      />

      <div className="relative w-full max-w-4xl">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="mb-4 inline-flex items-center gap-2 rounded-md px-1 py-1.5 text-sm font-medium text-slate-600 transition hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E84C3D]"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Back to OmniRisk
          </button>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 bg-white rounded-2xl shadow-[0_30px_80px_-40px_rgba(15,23,42,0.35)] overflow-hidden border border-slate-200">
          {/* Left Brand Panel */}
          <div className="bg-slate-50 p-8 flex flex-col justify-between border-b md:border-b-0 md:border-r border-slate-200">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FFF1EF] border border-[#F6CBC5] text-[#B4311F] text-xs font-mono mb-6">
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                INDIA-EXCLUSIVE COMMERCIAL P&amp;C COPILOT
              </div>

              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#E84C3D] to-[#D43D2E] flex items-center justify-center shadow-[0_8px_18px_-8px_rgba(232,76,61,0.7)]">
                  <ShieldCheck className="w-6 h-6 text-white" aria-hidden="true" />
                </div>
                <div>
                  <h1 className="text-xl font-extrabold font-display tracking-tight text-slate-900"><BrandName /></h1>
                  <p className="text-xs text-slate-600 font-mono mt-0.5">Dual-Namespace RAG + Pydantic v2</p>
                </div>
              </div>

              <p className="text-sm text-slate-600 leading-relaxed mt-4">
                Pre-underwriting risk triage across IRDAI standardized products (BSUS, BLUS, SFSP, IAR),
                State Fire NOCs, NBC Part 4 occupancies, BIS Seismic Zones, and STFI perils in under 20 seconds.
              </p>
            </div>

            <div className="space-y-3 mt-8 pt-6 border-t border-slate-200 text-xs text-slate-600">
              <div className="flex items-center justify-between gap-3">
                <span>Target Assessment SLA</span>
                <span className="text-[#047857] font-mono font-semibold">&lt; 10s Synthesis / &lt; 20s E2E</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span>Multi-Tenant Scoping</span>
                <span className="text-slate-900 font-mono font-medium">JWT RBAC + Chroma client_id</span>
              </div>
            </div>
          </div>

          {/* Right Form Panel */}
          <div className="p-8 flex flex-col justify-center bg-white">
            <h2 className="text-xl font-bold font-display text-slate-900">Underwriter Sign In</h2>
            <p className="text-sm text-slate-600 mt-1 mb-5">Authenticate as an Underwriter or Corporate Rulebook Admin.</p>

            <div className="mb-6 flex items-start gap-2.5 rounded-lg border border-[#F6CBC5] bg-[#FFF8F6] p-3 text-[13px] leading-snug text-[#7A231A]">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                <strong className="font-semibold">Restricted Access.</strong> Authorized Underwriters Only. There is no new user registration; accounts are
                provisioned by an administrator.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="login-email" className="block text-[11px] font-mono font-semibold text-slate-600 uppercase tracking-wider mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-3" aria-hidden="true" />
                  <input
                    id="login-email"
                    type="email"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full pl-9 pr-3 py-2.5 text-sm bg-white text-slate-900 placeholder-slate-400 border border-slate-300 rounded-lg focus:border-[#E84C3D] focus:ring-1 focus:ring-[#E84C3D] outline-none transition"
                    placeholder="priya.underwriter@omnirisk.in"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="login-password" className="block text-[11px] font-mono font-semibold text-slate-600 uppercase tracking-wider mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-3" aria-hidden="true" />
                  <input
                    id="login-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full pl-9 pr-3 py-2.5 text-sm bg-white text-slate-900 placeholder-slate-400 border border-slate-300 rounded-lg focus:border-[#E84C3D] focus:ring-1 focus:ring-[#E84C3D] outline-none transition"
                    placeholder="••••••••"
                  />
                </div>
              </div>

              {error && (
                <div role="alert" className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 bg-[#D43D2E] hover:bg-[#C9372A] disabled:opacity-60 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 transition shadow-[0_8px_18px_-10px_rgba(212,61,46,0.9)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                {submitting ? 'Signing in...' : 'Sign In'}
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </form>

            {import.meta.env.VITE_ENABLE_DEMO_LOGIN === 'true' &&
              import.meta.env.VITE_DEMO_UNDERWRITER_EMAIL &&
              import.meta.env.VITE_DEMO_UNDERWRITER_PASSWORD && (
                <div className="mt-6 pt-5 border-t border-slate-200">
                  <p className="text-[11px] font-mono font-semibold text-slate-600 uppercase tracking-wider mb-2.5">
                    Quick Demo Access (Development Only)
                  </p>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() =>
                        quickLogin(
                          import.meta.env.VITE_DEMO_UNDERWRITER_EMAIL,
                          import.meta.env.VITE_DEMO_UNDERWRITER_PASSWORD,
                        )
                      }
                      className="p-2.5 text-left rounded-lg bg-slate-50 border border-slate-200 hover:border-[#E84C3D]/60 hover:bg-white transition"
                    >
                      <div className="text-xs font-semibold text-slate-900">Underwriter</div>
                      <div className="text-[11px] font-mono text-[#C9372A] font-medium">UNDERWRITER</div>
                    </button>
                    {import.meta.env.VITE_DEMO_ADMIN_EMAIL && import.meta.env.VITE_DEMO_ADMIN_PASSWORD && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() =>
                          quickLogin(
                            import.meta.env.VITE_DEMO_ADMIN_EMAIL,
                            import.meta.env.VITE_DEMO_ADMIN_PASSWORD,
                          )
                        }
                        className="p-2.5 text-left rounded-lg bg-slate-50 border border-slate-200 hover:border-amber-500/60 hover:bg-white transition"
                      >
                        <div className="text-xs font-semibold text-slate-900">Admin</div>
                        <div className="text-[11px] font-mono text-amber-700 font-medium">ADMIN</div>
                      </button>
                    )}
                  </div>
                </div>
              )}
          </div>
        </div>
      </div>
    </div>
  );
}
