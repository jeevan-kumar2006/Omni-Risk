/** Slide order shared by the page and the progress rail. */
export const SLIDES = [
  { id: 'hero', label: 'OmniRisk' },
  { id: 'records', label: 'Track record' },
  { id: 'services', label: 'Our services' },
  { id: 'expect', label: 'What you can expect' },
  { id: 'intelligence', label: 'Physical intelligence' },
  { id: 'bucket', label: 'What lands on your bucket' },
  { id: 'work', label: 'Who does your work' },
  { id: 'security', label: 'Security & data protection' },
  { id: 'finale', label: 'OMNIRISK' },
  { id: 'contact', label: 'Contact the Team' },
] as const;

export type SlideId = (typeof SLIDES)[number]['id'];
