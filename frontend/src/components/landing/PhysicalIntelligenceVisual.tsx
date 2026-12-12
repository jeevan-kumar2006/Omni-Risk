import { useInView } from '../../hooks/useInView';

const PINS = [
  { n: 1, label: 'Roof envelope', detail: 'Material, age and structural condition', color: '#E84C3D', x: 338, y: 138 },
  { n: 2, label: 'Sprinkler grid', detail: 'Coverage, hydrant ring and Fire NOC', color: '#059669', x: 246, y: 172 },
  { n: 3, label: 'Seismic zone', detail: 'BIS IS 1893 zone and structural checks', color: '#0F172A', x: 246, y: 352 },
  { n: 4, label: 'Flood elevation', detail: 'Plinth height against flood level', color: '#0284C7', x: 508, y: 300 },
] as const;

const SPRINKLER_X = [124, 170, 216, 262, 308, 354];

/**
 * Light-mode architectural blueprint of a commercial facility with four inspection callouts.
 * Animations start once the figure scrolls into view and are disabled under prefers-reduced-motion.
 */
export function PhysicalIntelligenceVisual() {
  const [ref, inView] = useInView<HTMLDivElement>({ threshold: 0.3 });

  return (
    <figure ref={ref} className={`bp ${inView ? 'is-in' : ''}`}>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_24px_60px_-30px_rgba(15,23,42,0.25)]">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
          <span className="font-mono text-[11px] font-medium text-slate-600">Property Risk Blueprint</span>
          <span className="font-mono text-[11px] text-slate-500">Illustrative facility · Group G-2</span>
        </div>

        <svg
          viewBox="0 0 560 400"
          role="img"
          aria-labelledby="bp-title bp-desc"
          className="block h-auto w-full"
        >
          <title id="bp-title">Property risk blueprint</title>
          <desc id="bp-desc">
            A warehouse with four inspection points: the roof envelope, the sprinkler grid, the seismic zone beneath the building, and the flood level
            against the plinth.
          </desc>
          <defs>
            <pattern id="bp-grid" width="20" height="20" patternUnits="userSpaceOnUse">
              <path d="M20 0H0V20" fill="none" stroke="#E2E8F0" strokeWidth="1" />
            </pattern>
            <pattern id="bp-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="8" stroke="#CBD5E1" strokeWidth="1" />
            </pattern>
            <clipPath id="bp-ground">
              <rect x="0" y="310" width="560" height="90" />
            </clipPath>
            <clipPath id="bp-canal">
              <rect x="480" y="296" width="60" height="70" />
            </clipPath>
          </defs>

          {/* Paper */}
          <rect width="560" height="400" fill="#FFFFFF" />
          <rect width="560" height="310" fill="url(#bp-grid)" />

          {/* Ground */}
          <rect x="0" y="310" width="560" height="90" fill="#F8FAFC" />
          <rect x="0" y="310" width="560" height="90" fill="url(#bp-hatch)" opacity="0.7" />
          <line x1="0" y1="310" x2="560" y2="310" stroke="#94A3B8" strokeWidth="1.5" />

          {/* Seismic: waves from beneath the building, plus a seismograph trace */}
          <g clipPath="url(#bp-ground)">
            <circle cx="246" cy="352" r="44" fill="none" stroke="#E84C3D" strokeWidth="1.5" className="bp-quake" />
            <circle cx="246" cy="352" r="44" fill="none" stroke="#E84C3D" strokeWidth="1.5" className="bp-quake bp-quake-2" />
            <circle cx="246" cy="352" r="44" fill="none" stroke="#E84C3D" strokeWidth="1.5" className="bp-quake bp-quake-3" />
          </g>
          <polyline
            points="20,384 80,384 96,376 112,392 128,380 150,386 190,386 206,370 222,398 238,374 256,390 276,384 330,384 346,378 360,390 376,382 420,384 540,384"
            fill="none"
            stroke="#64748B"
            strokeWidth="1.5"
            strokeLinejoin="round"
            pathLength="1"
            className="bp-draw"
          />

          {/* Plinth and hall */}
          <rect x="88" y="292" width="316" height="18" fill="#E2E8F0" stroke="#64748B" strokeWidth="1.5" />
          <rect x="90" y="160" width="312" height="132" fill="#FFFFFF" stroke="#334155" strokeWidth="2" pathLength="1" className="bp-draw" />

          {/* Office block */}
          <rect x="402" y="204" width="70" height="88" fill="#FFFFFF" stroke="#334155" strokeWidth="2" pathLength="1" className="bp-draw" />
          <line x1="396" y1="204" x2="478" y2="204" stroke="#334155" strokeWidth="3" strokeLinecap="round" />
          <rect x="414" y="222" width="18" height="16" fill="#F1F5F9" stroke="#94A3B8" />
          <rect x="442" y="222" width="18" height="16" fill="#F1F5F9" stroke="#94A3B8" />
          <rect x="426" y="256" width="22" height="36" fill="#F1F5F9" stroke="#94A3B8" />

          {/* Loading doors and high windows */}
          {[116, 186, 256, 326].map((x) => (
            <rect key={x} x={x} y="238" width="50" height="54" fill="#F1F5F9" stroke="#94A3B8" strokeWidth="1.5" />
          ))}
          {[110, 156, 202, 248, 294, 340, 372].map((x) => (
            <rect key={x} x={x} y="204" width="14" height="12" fill="#F1F5F9" stroke="#CBD5E1" />
          ))}

          {/* Roof */}
          <polygon points="80,160 246,118 412,160" fill="#F8FAFC" stroke="#334155" strokeWidth="2" strokeLinejoin="round" pathLength="1" className="bp-draw" />
          <path d="M80 160 L246 118 L412 160" fill="none" stroke="#E84C3D" strokeWidth="3.5" strokeLinecap="round" className="bp-roof" />

          {/* Sprinkler grid inside the hall */}
          <line x1="104" y1="176" x2="388" y2="176" stroke="#059669" strokeWidth="3" strokeLinecap="round" />
          {SPRINKLER_X.map((x) => (
            <g key={x}>
              <line x1={x} y1="176" x2={x} y2="186" stroke="#059669" strokeWidth="2" />
              <circle cx={x} cy="190" r="4" fill="#FFFFFF" stroke="#059669" strokeWidth="2" />
            </g>
          ))}

          {/* Hydrant */}
          <rect x="52" y="288" width="10" height="22" rx="2" fill="#E84C3D" />
          <rect x="49" y="284" width="16" height="6" rx="2" fill="#C9372A" />

          {/* Flood level and canal */}
          <line x1="20" y1="300" x2="540" y2="300" stroke="#0284C7" strokeWidth="1.5" strokeDasharray="6 5" />
          <rect x="480" y="310" width="60" height="56" fill="#E0F2FE" stroke="#7DD3FC" />
          <g clipPath="url(#bp-canal)">
            <path
              d="M450 312 q7.5 -7 15 0 t15 0 t15 0 t15 0 t15 0 t15 0 t15 0 t15 0 t15 0"
              fill="none"
              stroke="#0284C7"
              strokeWidth="2"
              className="bp-wave"
            />
          </g>

          {/* Inspection pins */}
          {PINS.map((p) => (
            <g key={p.n}>
              <circle cx={p.x} cy={p.y} r="12" fill={p.color} opacity="0.35" className="bp-pulse" />
              <circle cx={p.x} cy={p.y} r="12" fill={p.color} stroke="#FFFFFF" strokeWidth="2.5" />
              <text x={p.x} y={p.y + 4.5} textAnchor="middle" fontSize="13" fontWeight="700" fill="#FFFFFF" fontFamily="Inter, system-ui, sans-serif">
                {p.n}
              </text>
            </g>
          ))}
        </svg>

        <ol className="grid divide-y divide-slate-200 border-t border-slate-200 sm:grid-cols-2 sm:divide-y-0">
          {PINS.map((p) => (
            <li key={p.n} className="flex items-start gap-3 border-slate-200 px-4 py-3 sm:border-b sm:odd:border-r sm:[&:nth-last-child(-n+2)]:border-b-0">
              <span
                className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-[12px] font-bold text-white"
                style={{ backgroundColor: p.color }}
                aria-hidden="true"
              >
                {p.n}
              </span>
              <span className="min-w-0">
                <span className="block text-[14px] font-semibold text-slate-900">{p.label}</span>
                <span className="block text-[13px] leading-snug text-slate-600">{p.detail}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </figure>
  );
}
