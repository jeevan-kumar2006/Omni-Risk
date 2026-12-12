import type { ReactNode } from 'react';
import { useInView } from '../../hooks/useInView';

interface RevealProps {
  children: ReactNode;
  variant?: 'up' | 'scale';
  /** Stagger step, 0–6 (each step is 80 ms). */
  delay?: number;
  className?: string;
}

/**
 * Fades its content in when scrolled into view (see .reveal-* in index.css).
 * Keep hover transforms on a child element: the reveal owns this element's transform.
 */
export function Reveal({ children, variant = 'up', delay = 0, className = '' }: RevealProps) {
  const [ref, inView] = useInView<HTMLDivElement>({ threshold: 0.15 });
  const base = variant === 'scale' ? 'reveal-scale' : 'reveal-up';
  return (
    <div ref={ref} className={`${base} ${delay ? `reveal-delay-${delay}` : ''} ${inView ? 'is-in' : ''} ${className}`}>
      {children}
    </div>
  );
}
