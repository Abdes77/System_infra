import { useIsMobile } from '@erp/ui';
import { useEffect, useState } from 'react';
import { useBottomBarHeight } from '../../parts/bottom-bar';

/**
 * How far above the lower edge the "Save" bar stands. `useBottomBarHeight` measures at a resize,
 * when the app has not yet drawn the bottom bar of a window that has just become a phone's (a
 * tablet that is turned); so this draws the page once more a frame later, and it measures again.
 */
export function useBarOffset(): number {
  const phone = useIsMobile();
  const [, setDrawn] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setDrawn(phone));
    return () => cancelAnimationFrame(frame);
  }, [phone]);
  return useBottomBarHeight();
}
