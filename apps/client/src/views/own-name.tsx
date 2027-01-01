// The line above the first page that asks a member without a name for it, once (TUI04;
// docs/DECISIONS.md, "KEEPER own name"). `me.get` says when to ask (`askName`). Save gives the
// account its name in every workspace; "Later" ends the asking in this one. No block: the name is
// no record of the workspace, and the line belongs to the person, not to a page of the company.
import { useTranslation } from '@erp/i18n';
import { Button, Input, Label, toast } from '@erp/ui';
import { conflictReason, errorCode, type ProblemMap, problemOf } from '@erp/ui/problem';
import { type FormEvent, type ReactElement, useId, useRef, useState } from 'react';
import { meQuery, queryClient } from '../api';
import { ownWork } from '../own-api';

const SAVE_PROBLEMS: ProblemMap = {
  'VALIDATION:required': 'ownName.required',
  'VALIDATION:too_long': 'ownName.tooLong',
  'VALIDATION:characters': 'ownName.characters',
  'VALIDATION:address': 'ownName.address',
};

/** The focus stood in the line, which is gone now: the page's title takes it. */
function focusPage(from: HTMLElement | null): void {
  const main = from?.closest('main') ?? null;
  const next = main?.querySelector<HTMLElement>('h1') ?? main;
  if (!next) return;
  if (!next.hasAttribute('tabindex')) next.tabIndex = -1;
  next.focus({ preventScroll: true });
}

export default function OwnName({ userId }: { userId: string }): ReactElement | null {
  const { t } = useTranslation(['shell', 'common']);
  const ids = useId();
  const [work] = useState(ownWork);
  const form = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  /** The line goes at once; `me` is read again for everything else that shows the name. */
  const done = (name?: string) => {
    focusPage(form.current);
    queryClient.setQueryData(meQuery().queryKey, (me) => {
      if (!me || me.user.id !== userId) return me;
      const { askName: _, ...rest } = me;
      return name === undefined ? rest : { ...rest, user: { ...rest.user, name } };
    });
    void queryClient.invalidateQueries({ queryKey: meQuery().queryKey });
  };

  const run = async (send: () => Promise<void>, failed: (error: unknown) => string) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await send();
    } catch (error) {
      if (!work.cache.mine()) return;
      // Somebody else may have signed in in another tab: the server refuses, and the page learns it.
      if (errorCode(error) === 'FORBIDDEN') {
        void queryClient.invalidateQueries({ queryKey: meQuery().queryKey });
      }
      setProblem(failed(error));
      field.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    const name = (field.current?.value ?? '').trim().replace(/\s+/gu, ' ');
    if (name === '') {
      setProblem('ownName.required');
      field.current?.focus();
      return;
    }
    void run(
      async () => {
        try {
          await work.api.me.setName({ userId, name });
        } catch (error) {
          if (errorCode(error) !== 'CONFLICT' || conflictReason(error) !== 'named') throw error;
          // Given meanwhile, in another tab or workspace: that name stands.
          toast.error(t('shell:ownName.already'));
          done();
          return;
        }
        toast.success(t('shell:ownName.saved'));
        done(name);
      },
      (error) => problemOf(error, SAVE_PROBLEMS, 'ownName.failed').key,
    );
  };

  const later = () =>
    void run(
      async () => {
        await work.api.me.nameLater({ userId });
        done();
      },
      () => 'ownName.failed',
    );

  const input = `${ids}name`;
  const help = `${ids}help`;
  const wrong = `${ids}wrong`;
  return (
    <form
      ref={form}
      noValidate
      onSubmit={save}
      data-slot="own-name"
      aria-labelledby={`${ids}label`}
      className="mb-4 flex flex-col gap-2 border-b pb-4"
    >
      <Label id={`${ids}label`} htmlFor={input}>
        {t('shell:ownName.label')}
      </Label>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          ref={field}
          id={input}
          name="name"
          autoComplete="name"
          dir="auto"
          className="max-w-xs flex-1 basis-48 max-md:h-11"
          aria-describedby={problem ? `${wrong} ${help}` : help}
          aria-invalid={problem !== null}
        />
        <Button type="submit" size="sm" className="max-md:min-h-11" disabled={busy}>
          {t('common:save')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="max-md:min-h-11"
          disabled={busy}
          onClick={later}
        >
          {t('shell:ownName.later')}
        </Button>
      </div>
      {problem ? (
        <p id={wrong} role="alert" className="text-sm text-destructive">
          {t(`shell:${problem}`)}
        </p>
      ) : null}
      <p id={help} className="text-sm text-muted-foreground">
        {t('shell:ownName.help')}
      </p>
    </form>
  );
}
