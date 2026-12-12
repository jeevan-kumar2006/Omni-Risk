/**
 * The OmniRisk wordmark text: "Omni" follows the theme, "Risk" is always coral.
 *  - light surfaces (landing, sign-in, dashboards in light mode): Omni = near-black
 *  - dark surfaces (dashboards in dark mode): Omni = white
 * The colour switch lives in index.css (.brand-omni) so it follows the theme automatically.
 */
export function BrandName({ upper = false }: { upper?: boolean }) {
  return (
    <>
      <span className="brand-omni">{upper ? 'OMNI' : 'Omni'}</span>
      <span className="text-[#E84C3D]">{upper ? 'RISK' : 'Risk'}</span>
    </>
  );
}
