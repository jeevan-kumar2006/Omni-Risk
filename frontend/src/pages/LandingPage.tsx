import { BrandName } from '../components/BrandName';
import { useEffect, type ComponentType, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowRight,
  BadgeCheck,
  Building2,
  ClipboardCheck,
  Factory,
  FileCheck2,
  FileText,
  Fingerprint,
  Flame,
  Headset,
  HardHat,
  KeyRound,
  Layers,
  ListChecks,
  Mail,
  MapPinned,
  Receipt,
  ScrollText,
  ShieldCheck,
  Store,
  UserCheck,
  Vault,
  Warehouse,
} from 'lucide-react';
import { AnimatedCounter } from '../components/landing/AnimatedCounter';
import { ContactTeamSection } from '../components/landing/ContactTeamSection';
import { LandingNavbar } from '../components/landing/LandingNavbar';
import { PhysicalIntelligenceVisual } from '../components/landing/PhysicalIntelligenceVisual';
import { Reveal } from '../components/landing/Reveal';
import { SlideProgressRail } from '../components/landing/SlideProgressRail';
import { SLIDES } from '../components/landing/slides';
import { useInView } from '../hooks/useInView';

type Icon = ComponentType<{ className?: string }>;

interface LandingPageProps {
  onSignIn: () => void;
}

/* ---------- Shared layout pieces ---------- */

function Slide({ id, tone = 'white', children, className = '' }: { id: string; tone?: 'white' | 'slate'; children: ReactNode; className?: string }) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={`relative flex min-h-screen snap-start items-center py-24 ${tone === 'slate' ? 'bg-slate-50' : 'bg-white'} ${className}`}
    >
      <div className="mx-auto w-full max-w-[1200px] px-5 sm:px-8 md:pr-16 lg:pr-8">{children}</div>
    </section>
  );
}

function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="mb-4 font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-[#C9372A]">{children}</p>;
}

function Heading({ id, children, className = '' }: { id: string; children: ReactNode; className?: string }) {
  return (
    <h2 id={id} className={`font-display text-[34px] font-extrabold leading-[1.08] tracking-tight text-slate-900 sm:text-[46px] ${className}`}>
      {children}
    </h2>
  );
}

/* ---------- 1 · Hero ---------- */

const AUDIENCES: { icon: Icon; label: string }[] = [
  { icon: Factory, label: 'Industrial estates' },
  { icon: Warehouse, label: 'Warehouses' },
  { icon: Building2, label: 'IT parks' },
  { icon: Store, label: 'MSMEs' },
];

function HeroSlide() {
  return (
    <Slide id="hero" className="overflow-hidden !pb-28 !pt-32">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              'linear-gradient(rgba(148,163,184,0.18) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.18) 1px, transparent 1px)',
            backgroundSize: '64px 64px',
            maskImage: 'radial-gradient(ellipse 80% 70% at 30% 45%, black 20%, transparent 78%)',
            WebkitMaskImage: 'radial-gradient(ellipse 80% 70% at 30% 45%, black 20%, transparent 78%)',
          }}
        />
        <div className="absolute -right-40 top-10 h-[460px] w-[460px] rounded-full bg-[#E84C3D]/[0.07] blur-3xl" />
      </div>

      <div className="relative">
        <Reveal>
          <p className="mb-6 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-[13px] font-medium text-slate-700 shadow-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-[#059669]" />
            Commercial property insurance, built for India
          </p>
        </Reveal>
        <Reveal delay={1}>
          <h1
            id="hero-title"
            className="font-display text-[clamp(60px,15.5vw,196px)] font-extrabold leading-[0.92] tracking-[-0.045em] text-slate-900"
          >
            <BrandName />
          </h1>
        </Reveal>
        <Reveal delay={2}>
          <p className="mt-8 max-w-[680px] text-[18px] leading-relaxed text-slate-600 sm:text-[20px]">
            OmniRisk is a modern commercial property insurance company built for Indian enterprises. We cover industrial estates, warehouses,
            IT parks and MSMEs with underwriting that reads your facility as it really is: how it is built, how it is protected and where it stands.
          </p>
        </Reveal>
        <Reveal delay={3}>
          <ul className="mt-8 flex flex-wrap gap-2.5">
            {AUDIENCES.map(({ icon: Icon, label }) => (
              <li key={label} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-[14px] font-medium text-slate-700">
                <Icon className="h-4 w-4 text-[#C9372A]" />
                {label}
              </li>
            ))}
          </ul>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' })}
              className="inline-flex items-center gap-2.5 rounded-xl border border-[#E84C3D]/70 bg-[#0B0B0D] px-5 py-3 text-[14px] font-semibold text-[#F4F4F5] shadow-[0_12px_28px_-12px_rgba(11,11,13,0.85)] transition hover:border-[#E84C3D] hover:bg-[#141418] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E84C3D]"
            >
              <Mail className="h-4 w-4 text-[#E84C3D]" aria-hidden="true" />
              <span>Contact the Team</span>
              <ArrowDown className="h-4 w-4 text-[#E84C3D]" aria-hidden="true" />
            </button>
          </div>
        </Reveal>
      </div>

      <a
        href="#records"
        aria-label="Scroll to track record"
        className="absolute bottom-8 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1.5 rounded-md px-3 py-1 font-mono text-[11px] font-medium text-slate-500 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#E84C3D]"
      >
        Scroll
        <ArrowDown className="h-4 w-4 animate-bounce motion-reduce:animate-none" aria-hidden="true" />
      </a>
    </Slide>
  );
}

/* ---------- 2 · Commercial property track record ---------- */

interface Stat {
  end: number;
  label: string;
  bar: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
}

const STATS: Stat[] = [
  { end: 4200, prefix: '₹', suffix: '+ Cr', label: 'Insured Property Value', bar: 88 },
  { end: 1850, suffix: '+', label: 'Commercial Facilities Protected', bar: 76 },
  { end: 98.4, decimals: 1, suffix: '%', label: 'Claim Settlement Ratio', bar: 98.4 },
  { end: 22, label: 'Industrial Corridors Covered', bar: 62 },
  { end: 24, prefix: '< ', suffix: ' hrs', label: 'Policy Turnaround', bar: 92 },
];

function StatCard({ stat, index, featured = false }: { stat: Stat; index: number; featured?: boolean }) {
  const [ref, inView] = useInView<HTMLDivElement>({ threshold: 0.4 });
  return (
    <div
      ref={ref}
      className={`flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${
        featured ? 'sm:row-span-2 sm:p-9' : ''
      }`}
    >
      <div>
        <p className="text-[14px] font-medium text-slate-600">{stat.label}</p>
        <AnimatedCounter
          end={stat.end}
          prefix={stat.prefix}
          suffix={stat.suffix}
          decimals={stat.decimals}
          className={`mt-3 block font-display font-extrabold leading-none tracking-tight text-slate-900 ${
            featured ? 'whitespace-nowrap text-[clamp(40px,4.2vw,64px)]' : 'whitespace-nowrap text-[36px] sm:text-[42px]'
          }`}
        />
      </div>
      <div aria-hidden="true" className={`h-1.5 overflow-hidden rounded-full bg-slate-100 ${featured ? 'mt-14' : 'mt-6'}`}>
        <div
          className="h-full rounded-full bg-[#E84C3D] transition-[width] duration-[1400ms] ease-out motion-reduce:transition-none"
          style={{ width: inView ? `${stat.bar}%` : '0%', transitionDelay: `${index * 140}ms` }}
        />
      </div>
    </div>
  );
}

function RecordsSlide() {
  return (
    <Slide id="records" tone="slate">
      <Reveal>
        <Eyebrow>Commercial property track record</Eyebrow>
        <Heading id="records-title" className="max-w-[760px]">
          Trusted with India&rsquo;s working facilities.
        </Heading>
      </Reveal>
      <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-[1.25fr_1fr_1fr]">
        <StatCard stat={STATS[0]} index={0} featured />
        {STATS.slice(1).map((s, i) => (
          <StatCard key={s.label} stat={s} index={i + 1} />
        ))}
      </div>
      <p className="mt-6 font-mono text-[12px] text-slate-500">Illustrative figures shown for demonstration purposes.</p>
    </Slide>
  );
}

/* ---------- 3 · Our services ---------- */

const SERVICES: { icon: Icon; code: string; name: string; band: string; body: string }[] = [
  {
    icon: Store,
    code: 'BSUS',
    name: 'Bharat Sookshma Udyam Suraksha',
    band: 'Value at risk up to ₹5 Cr',
    body: 'Fire and allied-peril cover for micro enterprises, with a fixed and transparent deductible.',
  },
  {
    icon: Factory,
    code: 'BLUS',
    name: 'Bharat Laghu Udyam Suraksha',
    band: 'Value at risk ₹5 Cr – ₹50 Cr',
    body: 'Cover for small and mid-sized units: factories, godowns, cold storage and commercial complexes.',
  },
  {
    icon: Flame,
    code: 'SFSP',
    name: 'Standard Fire & Special Perils',
    band: 'Value at risk ₹50 Cr – ₹100 Cr',
    body: 'Fire, lightning, explosion and special perils for larger sites, priced to the facility in front of us.',
  },
  {
    icon: Layers,
    code: 'IAR',
    name: 'Industrial All Risk & STFI Perils',
    band: 'Value at risk ₹100 Cr and above',
    body: 'All-risk protection for large industrial complexes, including storm, tempest, flood and inundation perils.',
  },
];

function ServicesSlide() {
  return (
    <Slide id="services">
      <Reveal>
        <Eyebrow>Our services</Eyebrow>
        <Heading id="services-title" className="max-w-[760px]">
          Commercial property cover, sized to your facility.
        </Heading>
      </Reveal>
      <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {SERVICES.map((s, i) => (
          <li key={s.code} className="flex">
            <Reveal delay={i + 1} className="flex w-full">
              <article className="group flex w-full flex-col rounded-2xl border border-slate-200 bg-white p-6 transition duration-300 hover:-translate-y-1.5 hover:border-slate-300 hover:shadow-[0_20px_40px_-20px_rgba(15,23,42,0.25)] motion-reduce:transition-none motion-reduce:hover:translate-y-0">
                <div className="flex items-center justify-between">
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#E84C3D]/10 text-[#C9372A] ring-1 ring-inset ring-[#E84C3D]/20">
                    <s.icon className="h-5 w-5" />
                  </span>
                  <span className="rounded-md bg-slate-900 px-2 py-1 font-mono text-[11px] font-semibold text-white">{s.code}</span>
                </div>
                <h3 className="mt-6 font-display text-[19px] font-bold leading-snug text-slate-900">{s.name}</h3>
                <p className="mt-2 font-mono text-[12px] font-medium text-[#047857]">{s.band}</p>
                <p className="mt-4 flex-1 text-[15px] leading-relaxed text-slate-600">{s.body}</p>
              </article>
            </Reveal>
          </li>
        ))}
      </ul>
    </Slide>
  );
}

/* ---------- 4 · What you can expect ---------- */

const EXPECT: { icon: Icon; title: string; body: string }[] = [
  {
    icon: ScrollText,
    title: 'Zero-Ambiguity Policy Wordings',
    body: 'Every clause, limit and deductible is written in plain language, so you know exactly what is covered before you ever need it.',
  },
  {
    icon: BadgeCheck,
    title: 'Rapid Risk Turnaround',
    body: 'Specialist review begins as soon as your property profile arrives, so a decision reaches you in hours rather than weeks.',
  },
  {
    icon: Receipt,
    title: 'Fair, Evidence-Backed Pricing',
    body: 'Facilities with a valid Fire NOC, working sprinklers and audited electrics are rewarded, and our pricing shows its working.',
  },
  {
    icon: ClipboardCheck,
    title: 'Proactive Risk Advisory',
    body: 'We point out the fix before it becomes a claim: an expiring NOC, an ageing roof, a gap in your fire protection.',
  },
];

function ExpectSlide() {
  return (
    <Slide id="expect" tone="slate">
      <div className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <Reveal>
          <Eyebrow>What you can expect</Eyebrow>
          <Heading id="expect-title">A promise we write into every policy.</Heading>
          <p className="mt-5 max-w-[440px] text-[17px] leading-relaxed text-slate-600">
            Insurance should be clear before the claim, not after it. This is what working with OmniRisk looks like.
          </p>
        </Reveal>
        <ul className="divide-y divide-slate-200 border-y border-slate-200">
          {EXPECT.map((e, i) => (
            <li key={e.title}>
              <Reveal delay={i + 1}>
                <div className="flex gap-5 py-6">
                  <span className="mt-0.5 grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white text-[#C9372A] ring-1 ring-inset ring-slate-200">
                    <e.icon className="h-5 w-5" />
                  </span>
                  <div>
                    <h3 className="font-display text-[20px] font-bold text-slate-900">{e.title}</h3>
                    <p className="mt-1.5 text-[16px] leading-relaxed text-slate-600">{e.body}</p>
                  </div>
                </div>
              </Reveal>
            </li>
          ))}
        </ul>
      </div>
    </Slide>
  );
}

/* ---------- 5 · Physical intelligence ---------- */

const PILLARS: { icon: Icon; title: string; body: string }[] = [
  {
    icon: HardHat,
    title: 'Structural & Roof Envelope Diagnostics',
    body: 'Roof material and age, construction grade and structural condition, checked against the standards that govern them.',
  },
  {
    icon: Flame,
    title: 'Fire & Life-Safety Telemetry',
    body: 'Fire NOC validity, sprinkler and hydrant coverage and electrical safety audits, read together as a picture of your safety posture.',
  },
  {
    icon: MapPinned,
    title: 'Geospatial Peril Intelligence',
    body: 'Seismic zone and floodplain exposure for your exact location, so cover and deductibles reflect the peril you actually face.',
  },
];

function IntelligenceSlide() {
  return (
    <Slide id="intelligence">
      <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-14">
        <div>
          <Reveal>
            <Eyebrow>Physical intelligence</Eyebrow>
            <Heading id="intelligence-title">We understand the building, not just the paperwork.</Heading>
          </Reveal>
          <ul className="mt-9 space-y-6">
            {PILLARS.map((p, i) => (
              <li key={p.title}>
                <Reveal delay={i + 1}>
                  <div className="flex gap-4">
                    <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-slate-900 text-white">
                      <p.icon className="h-[18px] w-[18px]" />
                    </span>
                    <div>
                      <h3 className="font-display text-[18px] font-bold text-slate-900">{p.title}</h3>
                      <p className="mt-1 text-[15.5px] leading-relaxed text-slate-600">{p.body}</p>
                    </div>
                  </div>
                </Reveal>
              </li>
            ))}
          </ul>
        </div>
        <Reveal variant="scale" delay={2}>
          <PhysicalIntelligenceVisual />
        </Reveal>
      </div>
    </Slide>
  );
}

/* ---------- 6 · What lands on your bucket ---------- */

const BUCKET: { icon: Icon; title: string; body: string }[] = [
  { icon: FileCheck2, title: 'Comprehensive Coverage Certificate', body: 'Your cover, in full, in plain language.' },
  { icon: Receipt, title: 'Transparent Peril & Deductible Breakdown', body: 'Every peril, limit and deductible, itemised.' },
  { icon: ShieldCheck, title: 'Facility Safety Health Report', body: 'How your site scores on fire, structure and exposure.' },
  { icon: ListChecks, title: 'Actionable Risk-Reduction Checklist', body: 'The specific fixes that improve your terms next time.' },
  { icon: Headset, title: 'Priority Claims Support', body: 'A direct line when you need it most.' },
];

function BucketSlide() {
  return (
    <Slide id="bucket" tone="slate">
      <div className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <Reveal>
          <Eyebrow>Value, delivered</Eyebrow>
          <Heading id="bucket-title">What Lands on Your Bucket</Heading>
          <p className="mt-5 max-w-[440px] text-[17px] leading-relaxed text-slate-600">
            You don&rsquo;t just receive a policy. Every client gets these five things, each one built to be used.
          </p>
        </Reveal>
        <Reveal variant="scale" delay={1}>
          <ul className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_20px_50px_-30px_rgba(15,23,42,0.25)]">
            {BUCKET.map((b) => (
              <li key={b.title} className="flex items-center gap-4 px-5 py-4 sm:px-6">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-[#059669]/10 text-[#047857] ring-1 ring-inset ring-[#059669]/20">
                  <b.icon className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-[17px] font-bold text-slate-900">{b.title}</span>
                  <span className="block text-[14.5px] text-slate-600">{b.body}</span>
                </span>
                <BadgeCheck className="hidden h-5 w-5 shrink-0 text-[#059669] sm:block" aria-hidden="true" />
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </Slide>
  );
}

/* ---------- 7 · Who does your work ---------- */

const WORK_STEPS: { icon: Icon; title: string; body: string }[] = [
  {
    icon: FileText,
    title: 'Share Your Property Profile',
    body: 'Send us your facility details and documents. We tell you exactly what we need and nothing more.',
  },
  {
    icon: UserCheck,
    title: 'Specialist Underwriter & Intelligence Review',
    body: 'An experienced underwriter reviews your risk, supported by our proprietary property intelligence.',
  },
  {
    icon: BadgeCheck,
    title: 'Tailored Commercial Cover Delivered',
    body: 'You receive cover shaped to your facility, with clear terms and a plan to improve them.',
  },
];

function WorkSlide() {
  return (
    <Slide id="work">
      <Reveal className="max-w-[760px]">
        <Eyebrow>How it works for you</Eyebrow>
        <Heading id="work-title">Who Does Your Work</Heading>
        <p className="mt-5 max-w-[620px] text-[17px] leading-relaxed text-slate-600">
          You share your property. Experienced underwriters, backed by our risk intelligence, take it from there.
        </p>
      </Reveal>

      <ol className="relative mt-14 grid gap-6 md:grid-cols-3">
        <span aria-hidden="true" className="absolute left-[16.6%] right-[16.6%] top-7 hidden h-px bg-gradient-to-r from-[#E84C3D]/60 via-slate-300 to-[#059669]/60 md:block" />
        {WORK_STEPS.map((s, i) => (
          <li key={s.title} className="relative">
            <Reveal delay={i + 1}>
              <div className="flex flex-col items-start md:items-center md:text-center">
                <span className="relative grid h-14 w-14 place-items-center rounded-full border border-slate-200 bg-white text-slate-900 shadow-sm">
                  <s.icon className="h-6 w-6" />
                  <span className="absolute -right-1 -top-1 grid h-6 w-6 place-items-center rounded-full bg-[#D43D2E] text-[12px] font-bold text-white">
                    {i + 1}
                  </span>
                </span>
                <h3 className="mt-5 font-display text-[20px] font-bold leading-snug text-slate-900">{s.title}</h3>
                <p className="mt-2 max-w-[340px] text-[15.5px] leading-relaxed text-slate-600">{s.body}</p>
              </div>
            </Reveal>
          </li>
        ))}
      </ol>

      <Reveal delay={4} className="mt-14">
        <div className="flex items-start gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-5 sm:items-center sm:p-6">
          <UserCheck className="mt-0.5 h-6 w-6 shrink-0 text-[#047857] sm:mt-0" aria-hidden="true" />
          <p className="text-[16px] leading-relaxed text-slate-700">
            <strong className="font-semibold text-slate-900">People make every decision.</strong> Our intelligence prepares the evidence; a human underwriter
            reviews it and stands behind the outcome.
          </p>
        </div>
      </Reveal>
    </Slide>
  );
}

/* ---------- 8 · Security & data protection ---------- */

const SECURITY: { icon: Icon; title: string; body: string; tag: string }[] = [
  {
    icon: Vault,
    title: 'Isolated Client Data Vaults',
    body: 'Each client’s documents live in their own scoped workspace. One client’s data is never used to assess another’s.',
    tag: 'Per-client isolation',
  },
  {
    icon: KeyRound,
    title: 'Closed Underwriter-Only Access',
    body: 'There are no public accounts and no self-registration. Only pre-provisioned underwriters and admins can sign in.',
    tag: 'Role-based access',
  },
  {
    icon: Fingerprint,
    title: 'Cryptographic Document Integrity',
    body: 'Every uploaded document is fingerprinted when it arrives, so any later change to it can be detected.',
    tag: 'SHA-256',
  },
  {
    icon: ScrollText,
    title: 'IRDAI-Aligned Audit Trails',
    body: 'Each assessment is kept as a numbered, time-stamped version with the policy version it was run against.',
    tag: 'Versioned records',
  },
];

function SecuritySlide() {
  return (
    <Slide id="security" tone="slate">
      <Reveal className="max-w-[760px]">
        <Eyebrow>Security &amp; data protection</Eyebrow>
        <Heading id="security-title">Your property data stays yours.</Heading>
        <p className="mt-5 max-w-[620px] text-[17px] leading-relaxed text-slate-600">
          Property details are confidential. OmniRisk is built so they stay that way, from the first upload to the last audit.
        </p>
      </Reveal>
      <ul className="mt-12 grid gap-4 sm:grid-cols-2">
        {SECURITY.map((s, i) => (
          <li key={s.title}>
            <Reveal delay={i + 1} className="h-full">
              <div className="flex h-full gap-5 rounded-2xl border border-slate-200 bg-white p-6">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-slate-900 text-white">
                  <s.icon className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="font-display text-[19px] font-bold text-slate-900">{s.title}</h3>
                  <p className="mt-1.5 text-[15.5px] leading-relaxed text-slate-600">{s.body}</p>
                  <span className="mt-3 inline-block rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11.5px] font-medium text-slate-700">
                    {s.tag}
                  </span>
                </div>
              </div>
            </Reveal>
          </li>
        ))}
      </ul>
    </Slide>
  );
}

/* ---------- 9 · Grand finale ---------- */

function FinaleSlide({ onSignIn }: { onSignIn: () => void }) {
  return (
    <section id="finale" aria-labelledby="finale-title" className="relative flex min-h-screen snap-start flex-col justify-between overflow-hidden bg-white pt-28">
      <h2 id="finale-title" className="sr-only">
        OmniRisk
      </h2>

      <div className="mx-auto w-full max-w-[1200px] px-5 sm:px-8 md:pr-16 lg:pr-8">
        <Reveal>
          <div className="grid gap-10 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <div>
              <span className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-gradient-to-br from-[#E84C3D] to-[#D43D2E]">
                  <ShieldCheck className="h-5 w-5 text-white" aria-hidden="true" />
                </span>
                <span className="font-display text-[19px] font-extrabold tracking-tight text-slate-900"><BrandName /></span>
              </span>
              <p className="mt-4 max-w-[320px] text-[15px] leading-relaxed text-slate-600">
                Commercial property insurance and underwriting intelligence for Indian enterprises.
              </p>
            </div>
            <nav aria-label="Footer">
              <p className="text-[13px] font-semibold text-slate-900">Explore</p>
              <ul className="mt-4 space-y-2.5">
                {SLIDES.filter((s) => ['services', 'expect', 'intelligence', 'security'].includes(s.id)).map((s) => (
                  <li key={s.id}>
                    <a href={`#${s.id}`} className="text-[14px] text-slate-600 transition-colors hover:text-slate-900">
                      {s.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
            <div>
              <p className="text-[13px] font-semibold text-slate-900">Access</p>
              <p className="mt-4 text-[14px] leading-relaxed text-slate-600">Authorized underwriters only. There are no public accounts.</p>
              <button
                type="button"
                onClick={onSignIn}
                className="mt-3 inline-flex items-center gap-1.5 rounded-md text-[14px] font-semibold text-[#C9372A] underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#E84C3D]"
              >
                Underwriter Sign In <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="mt-10 flex flex-col justify-between gap-2 border-t border-slate-200 pt-5 text-[13px] text-slate-500 sm:flex-row">
            <p>© {new Date().getFullYear()} OmniRisk. All rights reserved.</p>
            <p>Demonstration project. Figures shown are illustrative.</p>
          </div>
        </Reveal>
      </div>

      <div aria-hidden="true" className="select-none px-2 pt-10 sm:px-4">
        <p className="whitespace-nowrap text-center font-display text-[20.2vw] font-extrabold leading-[0.78] tracking-[-0.055em] text-slate-900">
          <BrandName upper />
        </p>
      </div>
    </section>
  );
}

/* ---------- Page ---------- */

/** Public one-slider homepage. The only auth action is "Sign In", which hands off to the existing login. */
export function LandingPage({ onSignIn }: LandingPageProps) {
  useEffect(() => {
    // Light page surface (no dark flash) and gentle slide snapping, only while this page is mounted.
    const root = document.documentElement;
    root.classList.add('light-surface', 'landing-snap');
    return () => root.classList.remove('light-surface', 'landing-snap');
  }, []);

  return (
    <div className="min-h-screen bg-white font-sans text-slate-900 antialiased selection:bg-[#E84C3D]/20">
      <a
        href="#hero-title"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-slate-900 focus:px-4 focus:py-2 focus:text-white"
      >
        Skip to content
      </a>
      <LandingNavbar onSignIn={onSignIn} />
      <SlideProgressRail />
      <main>
        <HeroSlide />
        <RecordsSlide />
        <ServicesSlide />
        <ExpectSlide />
        <IntelligenceSlide />
        <BucketSlide />
        <WorkSlide />
        <SecuritySlide />
        <FinaleSlide onSignIn={onSignIn} />
        <ContactTeamSection />
      </main>
    </div>
  );
}
