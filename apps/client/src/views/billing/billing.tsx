// What the shell holds of `/billing`: the status query (the read-only banner and the usage page
// read it too) and the layout of a locked workspace. The page itself is `billing-page.tsx`, a chunk
// of its own.
import { Button } from '@erp/ui';
import { api, signOut } from '../../api';

export const billingStatusQuery = () => ({
  queryKey: ['billing-status'] as const,
  queryFn: () => api.billing.status(),
});

/** The layout of a locked workspace: no sidebar and no configuration, only the way out. */
export function LockedLayout({
  name,
  headerStart,
  signOutLabel,
  onSignedOut,
  children,
}: {
  name: string;
  /** Before the sign-out button: the language switch. */
  headerStart?: React.ReactNode;
  signOutLabel: string;
  onSignedOut: () => void;
  children: React.ReactNode;
}) {
  return (
    // No frame around it: it keeps the notch and the home bar free itself.
    <div className="mx-auto flex min-h-svh max-w-3xl flex-col gap-6 px-[max(1.5rem,env(safe-area-inset-left,0px),env(safe-area-inset-right,0px))] pt-[max(1.5rem,env(safe-area-inset-top,0px))] pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
      <header className="flex items-center justify-between gap-4">
        <span className="truncate font-semibold">{name}</span>
        <div className="flex items-center gap-2">
          {headerStart}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={async () => {
              if (await signOut()) onSignedOut();
            }}
          >
            {signOutLabel}
          </Button>
        </div>
      </header>
      <main>{children}</main>
    </div>
  );
}
