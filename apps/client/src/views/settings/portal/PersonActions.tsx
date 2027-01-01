// What can be done with one person of the portal (autobuild/SPEC.md QU23.28): the menu of their row,
// with the question before disabling and removing, and the line that says what was done. Each row
// calls on its own, so only the row that is worked on is busy.
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@erp/ui';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { queryClient } from '../../../api';
import { type OwnWork, ownWork } from '../../../own-api';
import { PEOPLE_KEY, type PortalUserRow } from './queries';
import { type Action, refusalOf } from './texts';

type Call = Extract<Action, 'resend' | 'reset' | 'sessions' | 'disable' | 'enable' | 'remove'>;
type Choice = Call | 'change';

/** The call of an action; the number of ended sessions is all an answer says. */
async function run(work: OwnWork, call: Call, id: string): Promise<number> {
  const users = work.api.portalUsers;
  if (call === 'sessions') return (await users.sessionsEnd({ id })).ended;
  if (call === 'resend') await users.resendInvitation({ id });
  else if (call === 'reset') await users.resetSignIn({ id });
  else await users[call]({ id });
  return 0;
}

/** What was done or refused; `number` tells one message from an equal one before it. */
export type Said = { text: string; failed: boolean; focus: boolean; number: number };

/** The line above the list; it takes the focus after a row's action (`Said.focus`). */
export function SaidLine({ said }: { said: Said | null }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (said?.focus) box.current?.focus();
  }, [said]);
  return (
    <div
      ref={box}
      tabIndex={-1}
      data-slot="portal-said"
      className="rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 empty:hidden"
    >
      {said?.failed ? (
        <Alert variant="destructive">
          <AlertDescription>{said.text}</AlertDescription>
        </Alert>
      ) : said ? (
        <p role="status" className="text-sm">
          {said.text}
        </p>
      ) : null}
    </div>
  );
}

/**
 * What takes the focus when the row a drawer was opened from is gone at its closing: the line, or the
 * title of the list while the line says nothing (it is out of sight then and takes no focus).
 */
export const besideRow = () =>
  document.querySelector<HTMLElement>('[data-slot="portal-said"]:not(:empty)') ??
  document.querySelector<HTMLElement>('[data-slot="portal-people-title"]');

/** Whether the line took the focus already: a dialog that closes late must not take it back. */
export const lineHasFocus = () =>
  document.activeElement?.getAttribute('data-slot') === 'portal-said';

export function PersonActions({
  user,
  onChange,
  onSaid,
}: {
  user: PortalUserRow;
  onChange: (user: PortalUserRow) => void;
  /** `focus`: the person is still where the action left them, so the line may take the focus. */
  onSaid: (text: string, failed: boolean, focus: boolean) => void;
}) {
  const { t } = useTranslation('portalSettings');
  const [work] = useState(ownWork);
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<'disable' | 'remove' | null>(null);
  /** What was chosen in the menu, done once it has closed and the focus is back on its button. */
  const chosen = useRef<Choice | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const { name, email } = user;

  async function after(text: string, failed: boolean) {
    if (!work.cache.mine()) return;
    await work.cache.invalidateQueries({ queryKey: PEOPLE_KEY });
    if (!work.cache.mine()) return;
    // Who went on meanwhile (another row's menu, the search) is not torn away from there.
    const at = document.activeElement;
    onSaid(text, failed, !at?.isConnected || at === document.body || at === button.current);
  }
  const working = useMutation(
    {
      mutationFn: (call: Call) => run(work, call, user.id),
      onSuccess: (ended, call) =>
        after(
          t(
            `people.actions.done.${call}`,
            call === 'sessions' ? { count: ended, email } : { name, email },
          ),
          false,
        ),
      onError: (error, call) => {
        const refusal = refusalOf(call, error);
        return after(t(refusal.fields.id ?? refusal.general[0] ?? ''), true);
      },
    },
    queryClient,
  );
  const busy = working.isPending;

  function perform(choice: Choice) {
    if (choice === 'change') onChange(user);
    else if (choice === 'disable' || choice === 'remove') setAsking(choice);
    else working.mutate(choice);
  }

  const item = (choice: Choice, help?: string) => (
    <DropdownMenuItem
      data-action={choice}
      className="max-md:min-h-11"
      onSelect={() => {
        chosen.current = choice;
      }}
    >
      <span className="flex max-w-64 flex-col">
        <span>{t(`people.actions.${choice}`)}</span>
        {help ? <span className="text-xs text-muted-foreground">{help}</span> : null}
      </span>
    </DropdownMenuItem>
  );

  return (
    <>
      <DropdownMenu modal={false} open={open} onOpenChange={(next) => setOpen(next && !busy)}>
        <DropdownMenuTrigger asChild>
          <Button
            ref={button}
            type="button"
            variant="outline"
            size="sm"
            aria-label={t('people.actions.for', { email })}
            aria-disabled={busy || undefined}
            aria-busy={busy || undefined}
            className="self-start aria-disabled:opacity-50 max-md:h-11"
          >
            {t(busy ? 'people.actions.working' : 'people.columns.actions')}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          collisionPadding={8}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            button.current?.focus();
            const choice = chosen.current;
            chosen.current = null;
            if (choice) perform(choice);
          }}
        >
          {item('change')}
          {user.status === 'invited' ? item('resend') : null}
          {item('reset', t('people.actions.resetHelp'))}
          {item('sessions')}
          {item(user.status === 'disabled' ? 'enable' : 'disable')}
          {item('remove')}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={asking !== null} onOpenChange={(next) => (next ? undefined : setAsking(null))}>
        {asking ? (
          <DialogContent
            closeLabel={t('common:close')}
            className="bg-card"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (!lineHasFocus()) button.current?.focus();
            }}
          >
            <DialogHeader className="px-6 sm:ps-0">
              <DialogTitle className="leading-snug wrap-anywhere">
                {t(`people.actions.ask.${asking}.title`, { name })}
              </DialogTitle>
              <DialogDescription>
                {t(`people.actions.ask.${asking}.text`, { name })}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAsking(null)}>
                {t('common:cancel')}
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => {
                  setAsking(null);
                  working.mutate(asking);
                }}
              >
                {t(`people.actions.${asking}`)}
              </Button>
            </DialogFooter>
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  );
}
