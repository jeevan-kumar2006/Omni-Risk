import React, { useState } from 'react';
import { ShieldCheck, Lock, Mail, ArrowRight, Sparkles } from 'lucide-react';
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
    <div className="min-h-screen bg-[#0B0B0D] flex items-center justify-center p-6 relative overflow-hidden">
      {/* Subtle ambient obsidian glow */}
      <div className="pointer-events-none absolute -top-40 left-1/2 -translate-x-1/2 w-[720px] h-[360px] rounded-full bg-[#E84C3D]/10 blur-[120px]" />

      <div className="relative w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 bg-[#141418] rounded-2xl shadow-2xl overflow-hidden border border-[#26262C]">
        {/* Left Brand Panel */}
        <div className="bg-[#111114] text-[#F4F4F5] p-8 flex flex-col justify-between border-b md:border-b-0 md:border-r border-[#232329]">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#2A1517] border border-[#4A2024] text-[#FF6B6B] text-xs font-mono mb-6">
              <Sparkles className="w-3.5 h-3.5" />
              INDIA-EXCLUSIVE COMMERCIAL P&amp;C COPILOT
            </div>

            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#E84C3D] to-[#FF5A4E] flex items-center justify-center coral-glow">
                <ShieldCheck className="w-6 h-6 text-white" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-xl font-bold font-display tracking-tight text-[#F4F4F5]">
                    Omni Risk
                  </h1>
                  <span className="bg-[#2A1517] text-[#FF6B6B] border border-[#4A2024] text-[10px] font-medium px-2 py-0.5 rounded-full">
                    BETA
                  </span>
                </div>
                <p className="text-xs text-[#71717A] font-mono mt-0.5">Dual-Namespace RAG + Pydantic v2</p>
              </div>
            </div>

            <p className="text-sm text-[#A1A1AA] leading-relaxed mt-4">
              Pre-underwriting risk triage across IRDAI standardized products (BSUS, BLUS, SFSP, IAR),
              State Fire NOCs, NBC Part 4 occupancies, BIS Seismic Zones, and STFI perils in under 20 seconds.
            </p>
          </div>

          <div className="space-y-3 mt-8 pt-6 border-t border-[#232329] text-xs text-[#71717A]">
            <div className="flex items-center justify-between">
              <span>Target Assessment SLA</span>
              <span className="text-[#22C55E] font-mono font-semibold">&lt; 10s Synthesis / &lt; 20s E2E</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Multi-Tenant Scoping</span>
              <span className="text-[#F4F4F5] font-mono font-medium">JWT RBAC + Chroma client_id</span>
            </div>
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="p-8 flex flex-col justify-center bg-[#141418]">
          <h2 className="text-xl font-bold font-display text-[#F4F4F5]">Sign in to Workbench</h2>
          <p className="text-sm text-[#A1A1AA] mt-1 mb-6">
            Authenticate as an Underwriter or Corporate Rulebook Admin.
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-[11px] font-mono font-semibold text-[#A1A1AA] uppercase tracking-wider mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#71717A] absolute left-3 top-3" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 text-sm bg-[#16161B] text-[#F4F4F5] placeholder-[#71717A] border border-[#2A2A32] rounded-lg focus:border-[#E84C3D] focus:ring-1 focus:ring-[#E84C3D] outline-none transition"
                  placeholder="priya.underwriter@omnirisk.in"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-mono font-semibold text-[#A1A1AA] uppercase tracking-wider mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#71717A] absolute left-3 top-3" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 text-sm bg-[#16161B] text-[#F4F4F5] placeholder-[#71717A] border border-[#2A2A32] rounded-lg focus:border-[#E84C3D] focus:ring-1 focus:ring-[#E84C3D] outline-none transition"
                  placeholder="••••••••"
                />
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 bg-gradient-to-r from-[#E84C3D] to-[#FF5A4E] hover:brightness-110 disabled:opacity-60 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 transition coral-glow"
            >
              {submitting ? 'Signing in...' : 'Sign In'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {import.meta.env.VITE_ENABLE_DEMO_LOGIN === 'true' &&
            import.meta.env.VITE_DEMO_UNDERWRITER_EMAIL &&
            import.meta.env.VITE_DEMO_UNDERWRITER_PASSWORD && (
              <div className="mt-6 pt-5 border-t border-[#232329]">
                <p className="text-[11px] font-mono font-semibold text-[#71717A] uppercase tracking-wider mb-2.5">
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
                    className="p-2.5 text-left rounded-lg bg-[#16161B] border border-[#2A2A32] hover:border-[#E84C3D]/60 hover:bg-[#1E1E25] transition"
                  >
                    <div className="text-xs font-semibold text-[#F4F4F5]">Underwriter</div>
                    <div className="text-[11px] font-mono text-[#E84C3D] font-medium">UNDERWRITER</div>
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
                      className="p-2.5 text-left rounded-lg bg-[#16161B] border border-[#2A2A32] hover:border-[#F5A623]/60 hover:bg-[#1E1E25] transition"
                    >
                      <div className="text-xs font-semibold text-[#F4F4F5]">Admin</div>
                      <div className="text-[11px] font-mono text-[#F5A623] font-medium">ADMIN</div>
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
