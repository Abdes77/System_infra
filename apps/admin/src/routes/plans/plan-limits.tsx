// The limits of a plan: every limit the plan holds (the data, not a built-in list), each changed or
// removed in its row, and one row to add a limit, of a known name or a typed one. Every write is
// one `plans.setLimit`; on a plan that workspaces are on it asks first.
import type { Plan } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { api, issuesOf } from '../../api';
import { sameSession } from '../../staff-session';
import { EmptyBox, Field, issueKeys, TableBox } from '../../views/page-parts';
import { useSameStaff } from '../../views/same-staff';
import { KNOWN_LIMIT_KEYS, limitDefault, limitHelp, limitName } from './limit-names';
import { LiveQuestion } from './live-question';
import { planScope, storePlan, wholeNumber } from './queries';

const NS = 'plansPage';
/** The choice of the add row for a name that is not in the list. */
const OTHER = '';
const SELECT = 'h-9 w-full rounded-md border bg-transparent px-3 text-sm';

type Change = { limitKey: string; value: number | null };
/** Where a change was started: the add row, or the row of its limit. */
type Sent = Change & { from: 'add' | 'row' };
type Errors = { from: 'add' | 'row'; key?: string[]; value?: string[] } | null;

/** The value as typed: 0 or more, else the code of what is wrong. */
function readValue(text: string): number | string {
  const value = wholeNumber(text.trim());
  return typeof value === 'number' && value < 0 ? 'out_of_range' : value;
}

export function PlanLimits({
  plan,
  canWrite,
  onStart,
  onSaved,
  onFailed,
}: {
  plan: Plan;
  canWrite: boolean;
  /** A new change begins: what was said of the last one goes. */
  onStart: () => void;
  onSaved: () => void;
  /** Refused, and not for a field that is drawn here. */
  onFailed: (error: unknown) => void;
}) {
  const { t, i18n } = useTranslation('admin');
  const queryClient = useQueryClient();
  const number = new Intl.NumberFormat(i18n.language);
  const [editing, setEditing] = useState<{ key: string; value: string } | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [typedKey, setTypedKey] = useState('');
  const [value, setValue] = useState('');
  const [errors, setErrors] = useState<Errors>(null);
  const [question, setQuestion] = useState<Sent | null>(null);
  /** The row whose "Change" button gets the focus when its change is over ('': the add row). */
  const [back, setBack] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);

  const sameStaff = useSameStaff(
    editing !== null || question !== null || chosen !== null || `${typedKey}${value}` !== '',
  );
  /** True from the click on: `isPending` is drawn a turn later, after a second click. */
  const sending = useRef(false);

  const save = useMutation({
    scope: planScope(plan.key),
    mutationFn: async ({ limitKey, value }: Sent) => {
      await sameStaff();
      return api.plans.setLimit({ key: plan.key, limitKey, value });
    },
    onMutate: sameSession,
    onSuccess: (answer, sent, isMine) => {
      if (isMine()) storePlan(queryClient, answer);
      setErrors(null);
      onSaved();
      if (sent.from === 'add') {
        setChosen(null);
        setTypedKey('');
        setValue('');
      } else {
        // Another row that is being changed keeps what was typed.
        setEditing((row) => (row?.key === sent.limitKey ? null : row));
        setBack(sent.value === null ? '' : sent.limitKey);
      }
    },
    onError: (error, sent) => {
      const found: Errors = { from: sent.from };
      for (const { path, code } of issuesOf(error)) {
        if (path === 'limitKey') found.key = issueKeys(NS, code, 'limitKey');
        if (path === 'value') found.value = issueKeys(NS, code, 'value');
      }
      // A row has no field for its key, and a removal has none at all.
      const placed = sent.value !== null && (found.value || (sent.from === 'add' && found.key));
      setErrors(placed ? found : null);
      if (!placed) onFailed(error);
    },
  });

  const busy = save.isPending || question !== null;
  const send = async (sent: Sent): Promise<void> => {
    if (sending.current) return;
    sending.current = true;
    // A refusal is shown by `onError`.
    await save.mutateAsync(sent).catch(() => undefined);
    sending.current = false;
  };
  const begin = () => {
    setErrors(null);
    onStart();
  };
  const change = (sent: Sent) => {
    if (busy || sending.current) return;
    begin();
    if (plan.tenantCount > 0) setQuestion(sent);
    else void send(sent);
  };

  useEffect(() => {
    if (back === null || busy) return;
    const found = [...(root.current?.querySelectorAll<HTMLElement>('[data-change]') ?? [])].find(
      (el) => el.dataset.change === back,
    );
    (found ?? root.current?.querySelector<HTMLElement>('#limit-new'))?.focus();
    setBack(null);
  }, [back, busy]);

  const submitRow = (event: FormEvent) => {
    event.preventDefault();
    if (!editing || busy) return;
    const read = readValue(editing.value);
    if (typeof read === 'string') {
      begin();
      setErrors({ from: 'row', value: issueKeys(NS, read, 'value') });
      return;
    }
    change({ from: 'row', limitKey: editing.key, value: read });
  };

  const free = KNOWN_LIMIT_KEYS.filter((key) => !Object.hasOwn(plan.limits, key));
  // Until something is chosen, the first known name that the plan does not hold.
  const choice = chosen ?? free[0] ?? OTHER;
  const submitAdd = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const limitKey = choice === OTHER ? typedKey.trim() : choice;
    const read = readValue(value);
    // The server would write over the value the plan has; that is what the row's "Change" is for.
    const wrongKey =
      limitKey === '' ? 'required' : Object.hasOwn(plan.limits, limitKey) ? 'limit_exists' : null;
    if (wrongKey !== null || typeof read === 'string') {
      begin();
      setErrors({
        from: 'add',
        ...(wrongKey !== null ? { key: issueKeys(NS, wrongKey, 'limitKey') } : {}),
        ...(typeof read === 'string' ? { value: issueKeys(NS, read, 'value') } : {}),
      });
      return;
    }
    change({ from: 'add', limitKey, value: read });
  };
  const said = (from: 'add' | 'row', field: 'key' | 'value') => {
    const keys = errors?.from === from ? errors[field] : undefined;
    return keys ? t(keys) : undefined;
  };
  const fallback = choice === OTHER ? null : limitDefault(choice);
  const held = Object.entries(plan.limits).sort(([a], [b]) => (a < b ? -1 : 1));

  return (
    <section ref={root} data-slot="plan-limits" className="flex min-w-0 flex-col gap-3">
      <h2 className="m-0 text-lg font-semibold">{t('plansPage.limits')}</h2>
      {held.length === 0 ? (
        <EmptyBox title={t('plansPage.noLimitsTitle')} text={t('plansPage.noLimitsText')} />
      ) : (
        <TableBox wide label={t('plansPage.limits')}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('plansPage.limit')}</TableHead>
                <TableHead className="text-end">{t('plansPage.value')}</TableHead>
                {canWrite ? (
                  <TableHead>
                    <span className="sr-only">{t('plansPage.actions')}</span>
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {held.map(([key, amount]) => {
                const name = limitName(t, key);
                const open = canWrite && editing?.key === key;
                return (
                  <TableRow key={key} data-limit={key}>
                    <th scope="row" className="px-3 py-2 text-start align-middle font-medium">
                      <span className="block">{name}</span>
                      {name === key ? null : (
                        <span className="block text-[13px] font-normal text-muted-foreground">
                          {key}
                        </span>
                      )}
                    </th>
                    <TableCell
                      data-label={open ? undefined : t('plansPage.value')}
                      className="text-end tabular-nums"
                    >
                      {open ? (
                        <form id="limit-edit" noValidate onSubmit={submitRow}>
                          <Field
                            id="limit-edit-value"
                            label={t('plansPage.valueOf', { name })}
                            help={limitHelp(t, key, number)}
                            error={said('row', 'value')}
                          >
                            {(control) => (
                              <Input
                                {...control}
                                autoFocus
                                inputMode="numeric"
                                autoComplete="off"
                                readOnly={busy}
                                value={editing.value}
                                onChange={(e) => setEditing({ key, value: e.target.value })}
                              />
                            )}
                          </Field>
                        </form>
                      ) : (
                        number.format(amount)
                      )}
                    </TableCell>
                    {canWrite ? (
                      <TableCell>
                        <div className="flex flex-wrap justify-end gap-2">
                          {open ? (
                            <>
                              <Button
                                type="submit"
                                form="limit-edit"
                                size="sm"
                                aria-disabled={busy || undefined}
                              >
                                {t('common:save')}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  if (busy) return;
                                  setEditing(null);
                                  setErrors(null);
                                  setBack(key);
                                }}
                              >
                                {t('common:cancel')}
                              </Button>
                            </>
                          ) : (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                data-change={key}
                                aria-label={t('plansPage.changeLimit', { name })}
                                onClick={() => {
                                  if (busy) return;
                                  setErrors(null);
                                  setEditing({ key, value: String(amount) });
                                }}
                              >
                                {t('plansPage.change')}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                aria-label={t('plansPage.removeLimit', { name })}
                                aria-disabled={busy || undefined}
                                onClick={() => change({ from: 'row', limitKey: key, value: null })}
                              >
                                {t('plansPage.remove')}
                              </Button>
                            </>
                          )}
                        </div>
                      </TableCell>
                    ) : null}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableBox>
      )}
      {canWrite ? (
        <form noValidate className="flex flex-wrap items-start gap-3" onSubmit={submitAdd}>
          <div className="min-w-56">
            <Field
              id="limit-new"
              label={t('plansPage.newLimit')}
              help={
                fallback === null
                  ? undefined
                  : t('plansPage.without', { value: number.format(fallback) })
              }
              error={choice === OTHER ? undefined : said('add', 'key')}
            >
              {(control) => (
                <select
                  {...control}
                  className={SELECT}
                  value={choice}
                  onChange={(e) => {
                    setChosen(e.target.value);
                    setErrors(null);
                  }}
                >
                  {free.map((key) => (
                    <option key={key} value={key}>
                      {limitName(t, key)}
                    </option>
                  ))}
                  <option value={OTHER}>{t('plansPage.otherLimit')}</option>
                </select>
              )}
            </Field>
          </div>
          {choice === OTHER ? (
            <Field id="limit-key" label={t('plansPage.limitKey')} error={said('add', 'key')}>
              {(control) => (
                <Input
                  {...control}
                  autoCapitalize="none"
                  autoComplete="off"
                  readOnly={busy}
                  value={typedKey}
                  onChange={(e) => setTypedKey(e.target.value)}
                />
              )}
            </Field>
          ) : null}
          <Field
            id="limit-value"
            label={t('plansPage.value')}
            help={limitHelp(t, choice === OTHER ? typedKey.trim() : choice, number)}
            error={said('add', 'value')}
          >
            {(control) => (
              <Input
                {...control}
                inputMode="numeric"
                autoComplete="off"
                readOnly={busy}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            )}
          </Field>
          <Button
            type="submit"
            variant="outline"
            className="mt-5"
            aria-disabled={busy || undefined}
          >
            {t('plansPage.addLimit')}
          </Button>
        </form>
      ) : null}
      <LiveQuestion
        open={question !== null}
        kind="change"
        count={plan.tenantCount}
        busy={save.isPending}
        onConfirm={() =>
          question ? send(question).then(() => setQuestion(null)) : Promise.resolve()
        }
        onClose={() => setQuestion(null)}
      />
    </section>
  );
}
