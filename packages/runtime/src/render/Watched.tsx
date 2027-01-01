// What the form of an operation and the question before it are drawn in: a run goes on only once its
// window is gone and the focus is back.
import { type ReactNode, useEffect, useRef } from 'react';

/** Calls `gone` once the window is no longer drawn, after it has given the focus back. */
export function Watched({ gone, children }: { gone(): void; children: ReactNode }) {
  const drawn = useRef(false);
  const told = useRef(gone);
  told.current = gone;
  useEffect(() => {
    drawn.current = true;
    return () => {
      drawn.current = false;
      // A timer, so that it comes after the one with which the window gives the focus back.
      setTimeout(() => {
        if (!drawn.current) told.current();
      }, 0);
    };
  }, []);
  return children;
}
