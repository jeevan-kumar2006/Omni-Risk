/** Indian Rupee (INR) Lakhs/Crores & en-IN formatting utilities. */

export function formatInrExact(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '—';
  }
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatInrCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '—';
  }
  if (value >= 10_000_000) {
    return `₹${(value / 10_000_000).toFixed(2)} Cr`;
  }
  if (value >= 100_000) {
    return `₹${(value / 100_000).toFixed(2)} Lakhs`;
  }
  return formatInrExact(value);
}

export const IRDAI_PRODUCT_LABELS: Record<string, string> = {
  BSUS: 'Bharat Sookshma Udyam Suraksha (≤ ₹5 Cr)',
  BLUS: 'Bharat Laghu Udyam Suraksha (₹5–50 Cr)',
  SFSP: 'Standard Fire & Special Perils (> ₹50 Cr)',
  IAR: 'Industrial All Risks Policy (≥ ₹100 Cr)',
};
