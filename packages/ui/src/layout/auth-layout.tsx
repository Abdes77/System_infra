import type { ReactNode } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';

export type AuthLayoutProps = {
  /** Logo shown above the card. */
  logo?: ReactNode;
  title?: ReactNode;
  children?: ReactNode;
};

/** Centered card with a logo slot, for sign-in and sign-up screens. */
export function AuthLayout({ logo, title, children }: AuthLayoutProps) {
  return (
    <div
      data-slot="auth-layout"
      className="flex min-h-svh flex-col items-center justify-center gap-6 bg-muted p-6"
    >
      {logo ? (
        <div data-slot="auth-logo" className="flex items-center justify-center">
          {logo}
        </div>
      ) : null}
      <Card className="w-full max-w-sm">
        {title ? (
          <CardHeader>
            <CardTitle className="text-center">{title}</CardTitle>
          </CardHeader>
        ) : null}
        <CardContent>{children}</CardContent>
      </Card>
    </div>
  );
}
