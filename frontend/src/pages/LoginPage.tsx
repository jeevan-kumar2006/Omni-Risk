import React, { useState } from 'react';
import { ShieldCheck, Lock, Mail, ArrowRight, ExternalLink, Sparkles } from 'lucide-react';
import { API_BASE_URL } from '../api/client';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState('priya.underwriter@omnirisk.in');
  const [password, setPassword] = useState('Priya@OmniRisk2026');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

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
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 flex items-center justify-center p-6">
      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 bg-white rounded-2xl shadow-2xl overflow-hidden border border-slate-200">
        {/* Left Brand Panel */}
        <div className="bg-slate-900 text-white p-8 flex flex-col justify-between">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-200 text-xs font-medium mb-6">
              <Sparkles className="w-3.5 h-3.5" />
              India-Exclusive Commercial P&amp;C AI Copilot
            </div>
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2.5 bg-indigo-600 rounded-xl">
                <ShieldCheck className="w-7 h-7 text-white" />
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight">Omni Risk</h1>
                <p className="text-xs text-slate-400">Dual-Namespace RAG + Pydantic v2</p>
              </div>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed mt-4">
              Pre-underwriting risk triage across IRDAI standardized products (BSUS, BLUS, SFSP, IAR),
              State Fire NOCs, NBC Part 4 occupancies, BIS Seismic Zones, and STFI perils in under 20 seconds.
            </p>
          </div>

          <div className="space-y-3 mt-8 pt-6 border-t border-slate-800 text-xs text-slate-400">
            <div className="flex items-center justify-between">
              <span>Target Assessment SLA</span>
              <span className="text-emerald-400 font-semibold">&lt; 10s Synthesis / &lt; 20s E2E</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Multi-Tenant Scoping</span>
              <span className="text-slate-200 font-medium">JWT RBAC + Chroma client_id</span>
            </div>
            <a
              href={`${API_BASE_URL}/docs`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-indigo-300 hover:text-indigo-200 font-medium pt-1"
            >
              Open FastAPI Swagger /docs <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="p-8 flex flex-col justify-center">
          <h2 className="text-xl font-bold text-slate-900">Sign in to Workbench</h2>
          <p className="text-sm text-slate-500 mt-1 mb-6">
            Authenticate as an Underwriter or Corporate Rulebook Admin.
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
                  placeholder="priya.underwriter@omnirisk.in"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
                  placeholder="••••••••"
                />
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 transition"
            >
              {submitting ? 'Signing in...' : 'Sign In'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {import.meta.env.VITE_ENABLE_DEMO_LOGIN === 'true' &&
            import.meta.env.VITE_DEMO_UNDERWRITER_EMAIL &&
            import.meta.env.VITE_DEMO_UNDERWRITER_PASSWORD && (
              <div className="mt-6 pt-5 border-t border-slate-200">
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2.5">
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
                    className="p-2.5 text-left rounded-lg border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/50 transition"
                  >
                    <div className="text-xs font-semibold text-slate-800">Underwriter</div>
                    <div className="text-[11px] text-indigo-600 font-medium">UNDERWRITER</div>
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
                      className="p-2.5 text-left rounded-lg border border-slate-200 hover:border-amber-400 hover:bg-amber-50/50 transition"
                    >
                      <div className="text-xs font-semibold text-slate-800">Admin</div>
                      <div className="text-[11px] text-amber-700 font-medium">ADMIN</div>
                    </button>
                  )}
                </div>
              </div>
            )}
        </div>
      </div>
    </div>
  );
}
