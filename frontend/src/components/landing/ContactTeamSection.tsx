import React, { useState } from 'react';
import { Building2, CheckCircle2, Mail, MapPin, Phone, Send, ShieldCheck, User } from 'lucide-react';
import { apiClient } from '../../api/client';

export function ContactTeamSection() {
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [cityState, setCityState] = useState('');
  const [businessType, setBusinessType] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<{ company: string; id: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const created = await apiClient.submitPublicLead({
        company_name: companyName.trim(),
        contact_name: contactName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        city_state: cityState.trim() || undefined,
        business_type: businessType.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      setSubmittedRef({ company: created.company_name, id: created.id });
      setCompanyName('');
      setContactName('');
      setEmail('');
      setPhone('');
      setCityState('');
      setBusinessType('');
      setNotes('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit inquiry. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      id="contact"
      aria-labelledby="contact-title"
      className="relative flex min-h-screen snap-start items-center bg-[#0B0B0D] py-24 text-[#F4F4F5] overflow-hidden"
    >
      {/* Subtle obsidian coral ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 h-[340px] w-[680px] rounded-full bg-[#E84C3D]/12 blur-[120px]"
      />

      <div className="relative mx-auto w-full max-w-[1160px] px-5 sm:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Left Intro Column */}
          <div className="lg:col-span-5 space-y-5">
            <p className="inline-flex items-center gap-2 rounded-full border border-[#4A2024] bg-[#2A1517] px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#FF6B6B]">
              <ShieldCheck className="h-3.5 w-3.5" />
              Prospective Commercial Clients
            </p>
            <h2
              id="contact-title"
              className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-[#F4F4F5] leading-[1.06]"
            >
              Contact the Team
            </h2>
            <p className="text-sm sm:text-base text-[#A1A1AA] leading-relaxed">
              Looking to insure an industrial facility, warehouse, IT park, or MSME property in India? Share your business details below—our underwriting admin team will reach out to collect your documents, issue a 15-digit File ID, and onboard your commercial insurance file.
            </p>

            <div className="rounded-xl border border-[#232329] bg-[#141418] p-4 space-y-2.5 text-xs text-[#A1A1AA]">
              <div className="font-mono text-[11px] uppercase tracking-wider text-[#F4F4F5] font-semibold">
                What happens next
              </div>
              <p>1. Your inquiry routes directly to our Admin onboarding desk.</p>
              <p>2. An underwriting coordinator contacts you to collect GST/Valuation, Structural, Fire NOC, and Loss Run records.</p>
              <p>3. A dedicated underwriter runs IRDAI BSUS / BLUS / SFSP / IAR triage with full clause traceability.</p>
            </div>
          </div>

          {/* Right Dark Lead Capture Form */}
          <div className="lg:col-span-7">
            <div className="rounded-2xl border border-[#26262C] bg-[#141418] p-6 sm:p-8 shadow-2xl">
              {submittedRef ? (
                <div className="py-8 text-center space-y-4">
                  <div className="w-14 h-14 rounded-full bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-7 h-7 text-[#22C55E]" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-xl font-display font-bold text-[#F4F4F5]">
                      Inquiry Received
                    </h3>
                    <p className="text-sm text-[#A1A1AA] max-w-md mx-auto leading-relaxed">
                      Thank you! Your commercial property onboarding request for{' '}
                      <span className="font-semibold text-[#F4F4F5]">{submittedRef.company}</span> has been sent to our underwriting admin team. We will contact you shortly.
                    </p>
                  </div>
                  <div className="inline-block rounded-lg border border-[#232329] bg-[#0B0B0D] px-3.5 py-1.5 font-mono text-[11px] text-[#A1A1AA]">
                    Reference ID: {submittedRef.id.slice(0, 8).toUpperCase()}
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={() => setSubmittedRef(null)}
                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-[#2A2A32] bg-[#16161B] hover:bg-[#1E1E25] px-4 py-2 text-xs font-semibold text-[#F4F4F5] transition"
                    >
                      Submit Another Inquiry
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="lead-company" className="block text-[11px] font-mono font-semibold uppercase tracking-wider text-[#A1A1AA] mb-1.5">
                        Company / Business Name *
                      </label>
                      <div className="relative">
                        <Building2 className="w-4 h-4 text-[#71717A] absolute left-3 top-3" />
                        <input
                          id="lead-company"
                          type="text"
                          required
                          minLength={2}
                          value={companyName}
                          onChange={(e) => setCompanyName(e.target.value)}
                          placeholder="e.g., Cauvery Precision Forgings Pvt Ltd"
                          className="w-full rounded-lg border border-[#2A2A32] bg-[#0B0B0D] pl-9 pr-3 py-2.5 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-[#E84C3D] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="lead-contact" className="block text-[11px] font-mono font-semibold uppercase tracking-wider text-[#A1A1AA] mb-1.5">
                        Contact Person Name *
                      </label>
                      <div className="relative">
                        <User className="w-4 h-4 text-[#71717A] absolute left-3 top-3" />
                        <input
                          id="lead-contact"
                          type="text"
                          required
                          minLength={2}
                          value={contactName}
                          onChange={(e) => setContactName(e.target.value)}
                          placeholder="e.g., Ramesh Hegde"
                          className="w-full rounded-lg border border-[#2A2A32] bg-[#0B0B0D] pl-9 pr-3 py-2.5 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-[#E84C3D] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="lead-email" className="block text-[11px] font-mono font-semibold uppercase tracking-wider text-[#A1A1AA] mb-1.5">
                        Email Address *
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-[#71717A] absolute left-3 top-3" />
                        <input
                          id="lead-email"
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="ramesh@cauveryforgings.in"
                          className="w-full rounded-lg border border-[#2A2A32] bg-[#0B0B0D] pl-9 pr-3 py-2.5 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-[#E84C3D] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="lead-phone" className="block text-[11px] font-mono font-semibold uppercase tracking-wider text-[#A1A1AA] mb-1.5">
                        Phone Number *
                      </label>
                      <div className="relative">
                        <Phone className="w-4 h-4 text-[#71717A] absolute left-3 top-3" />
                        <input
                          id="lead-phone"
                          type="tel"
                          required
                          minLength={7}
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="+91 98450 12345"
                          className="w-full rounded-lg border border-[#2A2A32] bg-[#0B0B0D] pl-9 pr-3 py-2.5 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-[#E84C3D] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="lead-city" className="block text-[11px] font-mono font-semibold uppercase tracking-wider text-[#A1A1AA] mb-1.5">
                        City / State
                      </label>
                      <div className="relative">
                        <MapPin className="w-4 h-4 text-[#71717A] absolute left-3 top-3" />
                        <input
                          id="lead-city"
                          type="text"
                          value={cityState}
                          onChange={(e) => setCityState(e.target.value)}
                          placeholder="e.g., Bengaluru, Karnataka"
                          className="w-full rounded-lg border border-[#2A2A32] bg-[#0B0B0D] pl-9 pr-3 py-2.5 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-[#E84C3D] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="lead-business" className="block text-[11px] font-mono font-semibold uppercase tracking-wider text-[#A1A1AA] mb-1.5">
                        Business Type / Occupancy
                      </label>
                      <input
                        id="lead-business"
                        type="text"
                        value={businessType}
                        onChange={(e) => setBusinessType(e.target.value)}
                        placeholder="e.g., Auto Components Plant / Cold Storage"
                        className="w-full rounded-lg border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2.5 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-[#E84C3D] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="lead-notes" className="block text-[11px] font-mono font-semibold uppercase tracking-wider text-[#A1A1AA] mb-1.5">
                      Brief Notes / Estimated Sum Insured (INR)
                    </label>
                    <textarea
                      id="lead-notes"
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="e.g., Seeking BLUS coverage (~₹18 Cr Sum Insured) for Peenya Industrial Area unit..."
                      className="w-full rounded-lg border border-[#2A2A32] bg-[#0B0B0D] px-3 py-2.5 text-sm text-[#F4F4F5] placeholder-[#71717A] focus:border-[#E84C3D] focus:outline-none resize-none"
                    />
                  </div>

                  {errorMsg && (
                    <div role="alert" className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
                      {errorMsg}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 px-5 rounded-xl bg-gradient-to-r from-[#E84C3D] to-[#FF5A4E] hover:brightness-110 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition coral-glow"
                  >
                    <Send className="w-4 h-4" />
                    {submitting ? 'Sending Inquiry...' : 'Submit Onboarding Inquiry'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
