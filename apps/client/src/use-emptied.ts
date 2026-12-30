import { type RefObject, useEffect } from 'react';

/**
 * What is typed in this field goes when the browser leaves the page: a page it keeps in memory comes
 * back without a password or a code in it.
 */
export function useEmptied(field: RefObject<HTMLInputElement | null>): void {
  useEffect(() => {
    const leave = () => {
      if (field.current) field.current.value = '';
    };
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, [field]);
}
