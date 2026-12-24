// A link of the restore tab: a real address that the app opens without loading the page anew.
import { inAppHref } from '@erp/ui';
import type { ReactNode } from 'react';

export function Link({
  href,
  onNavigate,
  children,
}: {
  href: string;
  onNavigate: (href: string) => void;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      className="underline max-md:inline-flex max-md:min-h-11 max-md:items-center"
      onClick={(event) => {
        const path = inAppHref(event);
        if (path === null) return;
        event.preventDefault();
        onNavigate(path);
      }}
    >
      {children}
    </a>
  );
}
