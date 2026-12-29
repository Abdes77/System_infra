import type { ReactNode } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';

export type AuthLayoutProps = {
  /** Shown above the card: a logo, or logo and name (`AuthBrand`). */
  logo?: ReactNode;
  title?: ReactNode;
  children?: ReactNode;
  /** Shown under the card. */
  footer?: ReactNode;
};

/** Centered card with a logo slot, for sign-in and sign-up screens. */
export function AuthLayout({ logo, title, children, footer }: AuthLayoutProps) {
  return (
    <div
      data-slot="auth-layout"
      // The page reaches the screen's edges: what a notch or the home bar takes stays free.
      className="flex min-h-svh flex-col items-center justify-center gap-6 bg-muted px-[max(1.5rem,env(safe-area-inset-left,0px),env(safe-area-inset-right,0px))] pt-[max(1.5rem,env(safe-area-inset-top,0px))] pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]"
    >
      {logo ? (
        <div data-slot="auth-logo" className="flex max-w-full items-center justify-center">
          {logo}
        </div>
      ) : null}
      <Card className="w-full max-w-sm gap-5">
        {title ? (
          <CardHeader>
            <CardTitle className="text-center text-lg leading-tight font-bold">{title}</CardTitle>
          </CardHeader>
        ) : null}
        <CardContent>{children}</CardContent>
      </Card>
      {footer}
    </div>
  );
}
