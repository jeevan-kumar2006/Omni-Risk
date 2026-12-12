import { useEffect, useState } from 'react';
import { SLIDES, type SlideId } from './slides';

/** Fixed right-edge dots showing the current slide; click to jump. Hidden on small screens. */
export function SlideProgressRail() {
  const [active, setActive] = useState<SlideId>('hero');

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    // A slide is "current" while it crosses the middle of the viewport.
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(entry.target.id as SlideId);
        }
      },
      { rootMargin: '-50% 0px -50% 0px', threshold: 0 }
    );
    SLIDES.forEach(({ id }) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, []);

  return (
    <nav aria-label="Slide navigation" className="fixed right-4 top-1/2 z-40 hidden -translate-y-1/2 md:block lg:right-6">
      <ul className="flex flex-col items-end gap-1.5">
        {SLIDES.map(({ id, label }, i) => {
          const isActive = active === id;
          return (
            <li key={id}>
              <a
                href={`#${id}`}
                aria-label={`Slide ${i + 1} of ${SLIDES.length}: ${label}`}
                aria-current={isActive ? 'true' : undefined}
                className="group relative flex h-6 items-center justify-end gap-3 rounded-full pl-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E84C3D]"
              >
                <span className="pointer-events-none absolute right-6 whitespace-nowrap rounded-md bg-slate-900 px-2.5 py-1 text-[12px] font-medium text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                  {label}
                </span>
                <span
                  className={`block rounded-full transition-all duration-300 ${
                    isActive ? 'h-2.5 w-2.5 bg-[#E84C3D] ring-4 ring-[#E84C3D]/20' : 'h-2 w-2 bg-slate-300 group-hover:bg-slate-500'
                  }`}
                />
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
