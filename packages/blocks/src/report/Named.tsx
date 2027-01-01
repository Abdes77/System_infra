// What a report block draws once the names of its group keys are here.
import { type ReactNode, useEffect, useState } from 'react';
import { ReportLoading } from './ReportFrame.tsx';

/**
 * A later answer may bring a group whose name is not here yet: the block then stays, with where it
 * is scrolled and its focus, and the context says what is on its way.
 */
export function Named({ waits, children }: { waits: boolean; children: ReactNode }) {
  const [drawn, setDrawn] = useState(!waits);
  useEffect(() => {
    if (!waits) setDrawn(true);
  }, [waits]);
  return waits && !drawn ? <ReportLoading /> : children;
}
