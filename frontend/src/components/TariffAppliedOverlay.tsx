import { useEffect } from 'react';
import { CheckCircle2, Sparkles } from 'lucide-react';

export const TARIFF_CARTOON_STORAGE_KEY = 'omni_risk_tariff_cartoon_enabled';

export function isTariffCartoonEnabled(): boolean {
  try {
    const val = localStorage.getItem(TARIFF_CARTOON_STORAGE_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export function toggleTariffCartoonEnabled(): boolean {
  const next = !isTariffCartoonEnabled();
  try {
    localStorage.setItem(TARIFF_CARTOON_STORAGE_KEY, String(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

interface TariffAppliedOverlayProps {
  open: boolean;
  cartoonEnabled: boolean;
  clientName?: string;
  onClose: () => void;
}

export function TariffAppliedOverlay({
  open,
  cartoonEnabled,
  clientName,
  onClose,
}: TariffAppliedOverlayProps) {
  useEffect(() => {
    if (!open) return;
    const autoTimer = window.setTimeout(() => {
      onClose();
    }, 2850);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(autoTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-label="File submission confirmation"
      onClick={onClose}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-sm cursor-pointer select-none overflow-hidden tariff-backdrop-in"
    >
      <div
        className={`relative flex flex-col items-center justify-center px-6 py-8 max-w-xl w-full ${
          cartoonEnabled ? 'tariff-stage-shake' : ''
        }`}
      >
        {cartoonEnabled ? (
          <>
            {/* Cartoon Character Waddling from Right to Center + Slamming Rubber Stamp */}
            <div className="relative w-full h-56 flex items-center justify-center pointer-events-none">
              <div className="tariff-character-walk">
                <svg
                  viewBox="0 0 220 220"
                  className="w-48 h-48 drop-shadow-[0_14px_24px_rgba(0,0,0,0.65)]"
                  aria-hidden="true"
                >
                  {/* Ground shadow */}
                  <ellipse cx="110" cy="204" rx="52" ry="9" fill="rgba(0,0,0,0.45)" />

                  {/* Bouncy Legs */}
                  <g className="tariff-leg-left">
                    <rect x="86" y="156" width="16" height="36" rx="7" fill="#172554" />
                    <ellipse cx="91" cy="195" rx="13" ry="6" fill="#111827" />
                  </g>
                  <g className="tariff-leg-right">
                    <rect x="114" y="156" width="16" height="36" rx="7" fill="#1E3A8A" />
                    <ellipse cx="125" cy="195" rx="13" ry="6" fill="#111827" />
                  </g>

                  {/* Navy Suit Torso */}
                  <path
                    d="M68 102 C68 88 152 88 152 102 L148 164 C148 171 72 171 72 164 Z"
                    fill="#1E3A8A"
                    stroke="#0F172A"
                    strokeWidth="3"
                  />
                  {/* White Shirt V-Collar */}
                  <polygon points="94,95 126,95 110,136" fill="#F8FAFC" />
                  {/* Suit Lapels */}
                  <polygon points="94,95 82,118 102,134" fill="#172554" />
                  <polygon points="126,95 138,118 118,134" fill="#172554" />
                  {/* Oversized Red Tie */}
                  <polygon points="105,103 115,103 118,144 110,162 102,144" fill="#DC2626" stroke="#7F1D1D" strokeWidth="1.5" />
                  <polygon points="104,98 116,98 114,106 106,106" fill="#B91C1C" />
                  {/* Gold Lapel Pin */}
                  <circle cx="88" cy="116" r="3" fill="#FACC15" />

                  {/* Left Arm */}
                  <path
                    d="M144 106 C162 114 164 136 152 146"
                    fill="none"
                    stroke="#1E3A8A"
                    strokeWidth="15"
                    strokeLinecap="round"
                  />
                  <circle cx="151" cy="147" r="8" fill="#FDBA74" stroke="#9A3412" strokeWidth="1.5" />

                  {/* Head */}
                  <ellipse cx="110" cy="64" rx="31" ry="33" fill="#FDBA74" stroke="#9A3412" strokeWidth="2.5" />
                  {/* Rosy Cheeks */}
                  <ellipse cx="92" cy="70" rx="5.5" ry="3" fill="#FB7185" opacity="0.45" />
                  <ellipse cx="128" cy="70" rx="5.5" ry="3" fill="#FB7185" opacity="0.45" />
                  {/* Expressive Eyes & Brows */}
                  <path d="M91 55 Q98 51 104 55" stroke="#92400E" strokeWidth="2.5" fill="none" strokeLinecap="round" />
                  <path d="M116 55 Q122 51 129 55" stroke="#92400E" strokeWidth="2.5" fill="none" strokeLinecap="round" />
                  <circle cx="98" cy="62" r="3" fill="#0F172A" />
                  <circle cx="122" cy="62" r="3" fill="#0F172A" />
                  {/* Smirk / Determined Mouth */}
                  <path d="M100 79 Q110 74 120 79" stroke="#7C2D12" strokeWidth="2.5" fill="none" strokeLinecap="round" />

                  {/* Distinctive Golden-Blonde Swoop Hair */}
                  <path
                    d="M76 58 C74 30 96 18 124 22 C144 25 154 38 144 50 C134 40 112 38 92 46 C86 48 80 54 76 58 Z"
                    fill="#FACC15"
                    stroke="#CA8A04"
                    strokeWidth="2.5"
                  />
                  <path
                    d="M84 34 C104 22 134 26 149 39 C136 33 114 31 94 39"
                    fill="#FEF08A"
                    opacity="0.7"
                  />

                  {/* Right Stamp Arm + Giant Wooden Rubber Stamp (Slams Down!) */}
                  <g className="tariff-stamp-arm">
                    <path
                      d="M74 108 C54 114 44 124 44 136"
                      fill="none"
                      stroke="#1E3A8A"
                      strokeWidth="15"
                      strokeLinecap="round"
                    />
                    <circle cx="44" cy="136" r="8.5" fill="#FDBA74" stroke="#9A3412" strokeWidth="1.5" />
                    {/* Wooden Stamp Handle */}
                    <path
                      d="M36 122 C36 108 52 108 52 122 L49 144 L39 144 Z"
                      fill="#92400E"
                      stroke="#451A03"
                      strokeWidth="2"
                    />
                    {/* Stamp Base Block */}
                    <rect x="20" y="144" width="48" height="14" rx="3" fill="#B45309" stroke="#451A03" strokeWidth="2" />
                    {/* Red Ink Rubber Pad */}
                    <rect x="22" y="157" width="44" height="6" rx="1.5" fill="#DC2626" />
                  </g>
                </svg>
              </div>
            </div>

            {/* Bold Tilted Distressed Red Ink Seal: COMMISSION UPDATED */}
            <div className="tariff-seal-slam -mt-3">
              <div className="relative inline-block -rotate-6 rounded-xl border-[5px] border-double border-[#EF4444] bg-[#2A0D0E]/90 px-8 py-3.5 shadow-[0_0_40px_rgba(239,68,68,0.45)]">
                <div className="border-2 border-dashed border-[#EF4444]/75 rounded-lg px-5 py-2 text-center">
                  <div className="font-display text-2xl sm:text-4xl font-black tracking-[0.14em] text-[#F87171] uppercase drop-shadow-[0_2px_6px_rgba(239,68,68,0.5)]">
                    COMMISSION UPDATED
                  </div>
                </div>
              </div>
            </div>

            {/* Clean Sub-Pill */}
            <div className="tariff-pill-rise mt-6 inline-flex items-center gap-2 rounded-full border border-emerald-500/40 bg-[#111114]/95 px-5 py-2 text-xs sm:text-sm font-semibold text-[#F4F4F5] shadow-xl">
              <Sparkles className="w-4 h-4 text-[#F5A623]" />
              <span>File Submitted ·</span>
              <span className="font-mono font-bold text-[#22C55E]">+₹1,000 Credited</span>
            </div>
          </>
        ) : (
          /* Clean Corporate Stamp Mode (Ctrl + Shift + T toggled off) */
          <div className="tariff-seal-slam-instant flex flex-col items-center gap-4 rounded-2xl border border-[#2A2A32] bg-[#141418]/95 px-10 py-8 shadow-2xl">
            <div className="w-14 h-14 rounded-full bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8 text-[#22C55E]" />
            </div>
            <div className="text-center space-y-1">
              <div className="font-display text-xl font-bold tracking-wide text-[#F4F4F5] uppercase">
                FILE SUBMITTED · +₹1,000
              </div>
              {clientName && (
                <div className="text-xs text-[#A1A1AA]">{clientName} sent to Admin queue</div>
              )}
            </div>
          </div>
        )}

        <div className="mt-5 text-[11px] font-mono text-[#71717A]">
          Click anywhere or press Esc to dismiss · Ctrl+Shift+T toggles formal mode
        </div>
      </div>
    </div>
  );
}
