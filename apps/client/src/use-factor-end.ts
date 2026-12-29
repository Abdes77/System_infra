import { useEffect } from 'react';
import { tellFactor } from './session-signal';

/** The page of the sign-in that is here now; the same one drawn again is another object. */
let shown = {};

/**
 * On a page of the sign-in: when the person leaves it within the app, a second factor that the
 * other tabs were told of (`tellFactor`) is not entered here any more, unless the next page is one
 * of these too. Asked a moment later, because React may take a page away and put it back at once.
 */
export function useFactorEnd(): void {
  useEffect(() => {
    const mine = {};
    shown = mine;
    return () => {
      setTimeout(() => {
        if (shown === mine) tellFactor(false);
      });
    };
  }, []);
}
