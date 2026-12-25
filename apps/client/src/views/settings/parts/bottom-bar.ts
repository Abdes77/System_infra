import { useEffect, useRef, useState } from 'react';

/** The height of the app's bottom bar, so that a page's own "Save" bar stands above it. */
export function useBottomBarHeight(): number {
  const [height, setHeight] = useState(0);
  const measure = useRef(() =>
    setHeight(
      document.querySelector<HTMLElement>('[data-slot="bottom-nav-area"]')?.offsetHeight ?? 0,
    ),
  ).current;
  useEffect(() => measure());
  useEffect(() => {
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);
  return height;
}
