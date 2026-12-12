import { BrandName } from '../BrandName';
import { ArrowRight, Lock, Mail, ShieldCheck } from 'lucide-react';

interface LandingNavbarProps {
  onSignIn: () => void;
  onContactClick?: () => void;
}

export function LandingNavbar({ onSignIn, onContactClick }: LandingNavbarProps) {
  const handleContact = () => {
    if (onContactClick) {
      onContactClick();
      return;
    }
    document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-slate-200/80 bg-white/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-[1280px] items-center justify-between gap-4 px-5 sm:px-8">
        <a
          href="#hero"
          aria-label="OmniRisk, back to top"
          className="flex items-center gap-2.5 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#E84C3D]"
        >
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-gradient-to-br from-[#E84C3D] to-[#D43D2E] shadow-[0_6px_16px_-6px_rgba(232,76,61,0.6)]">
            <ShieldCheck className="h-5 w-5 text-white" aria-hidden="true" />
          </span>
          <span className="font-display text-[19px] font-extrabold tracking-tight text-slate-900"><BrandName /></span>
        </a>

        <div className="flex items-center gap-2.5 sm:gap-3">
          <span className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-[11px] font-medium text-slate-600 md:inline-flex">
            <Lock className="h-3 w-3 text-slate-500" aria-hidden="true" />
            Authorized Underwriters Only
          </span>
          <button
            type="button"
            onClick={handleContact}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#E84C3D]/60 bg-[#0B0B0D] px-3.5 sm:px-4 text-[13px] sm:text-[14px] font-semibold text-[#F4F4F5] shadow-[0_6px_18px_-8px_rgba(11,11,13,0.75)] transition hover:border-[#E84C3D] hover:bg-[#141418] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E84C3D]"
          >
            <Mail className="h-4 w-4 text-[#E84C3D]" aria-hidden="true" />
            <span>Contact the Team</span>
          </button>
          <button
            type="button"
            onClick={onSignIn}
            aria-label="Underwriter Sign In"
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#D43D2E] px-4 text-[14px] font-semibold text-white shadow-[0_6px_16px_-8px_rgba(212,61,46,0.8)] transition-colors hover:bg-[#C9372A] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            Sign In <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
