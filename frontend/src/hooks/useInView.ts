import { useEffect, useRef, useState } from 'react';

interface UseInViewOptions {
  /** Fraction of the element that must be visible (0–1). */
  threshold?: number;
  /** Stop observing after the first time the element enters view. */
  triggerOnce?: boolean;
  rootMargin?: string;
}

/**
 * Returns `[ref, isInView]`. Attach `ref` to an element to learn when it is on screen.
 * Falls back to "in view" where IntersectionObserver is unavailable so content is never hidden.
 */
export function useInView<T extends Element = HTMLDivElement>({
  threshold = 0.2,
  triggerOnce = true,
  rootMargin = '0px',
}: UseInViewOptions = {}) {
  const ref = useRef<T>(null);
  const [isInView, setIsInView] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setIsInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsInView(true);
          if (triggerOnce) observer.disconnect();
        } else if (!triggerOnce) {
          setIsInView(false);
        }
      },
      { threshold, rootMargin }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [threshold, triggerOnce, rootMargin]);

  return [ref, isInView] as const;
}
