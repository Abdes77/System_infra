// The data sources of the draft (QU06.12): the list with its actions beside the form of one
// source, one after the other on a phone. Every change is one `draftApply` through the draft
// store. What is typed and not saved is kept while the builder is open, so that a look at another
// section does not lose it; while it is not valid the builder says so and does not publish.
import type { DataSourceBody } from '@erp/config';
import { newId } from '@erp/db/id';
import { text, useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Badge, Button, cn } from '@erp/ui';
import { useCallback, useEffect, useId, useMemo, useReducer, useRef, useState } from 'react';
import { useBuilder, useKeyPrefix } from '../context.tsx';
import { FormLookupsProvider } from '../forms/index.ts';
import { lookupsOf } from '../page-editor/lookups.ts';
import { rolesOf } from '../roles-editor/model.ts';
import { type DraftIssue, type DraftSource, limitsOf } from '../source.ts';
import { Confirm } from './Confirm.tsx';
import { type ConnectionsState, useConnections } from './connections.ts';
import { isRule, mistakesOf, ruleOf } from './mistakes.ts';
import {
  bodyOf,
  type SourceForm as Form,
  formOf,
  fullKey,
  keyIssue,
  newForm,
  readInput,
  rowOperations,
  type SourceView,
  sameBody,
  saveOps,
  sourcesOf,
} from './model.ts';
import type { InputField } from './OperationInputs.tsx';
import { type Found, SourceForm, typeOf } from './SourceForm.tsx';
import { TryPanel } from './TryPanel.tsx';
import { pagesUsing } from './usage.ts';

/**
 * The list beside the form where both have room, else one after the other (always on a phone). By
 * the room there is, not by the width of the screen: the menu of the app takes its share of it.
 */
const LIST_SIZE = { flex: '1 1 16rem' } as const;
const DETAIL_SIZE = { flex: '4 1 26rem' } as const;

/** The cause the draft store holds publishing back for. */
const CAUSE = 'data-source';

/** The source in the form. */
interface OpenSource {
  id: string;
  /** What the form started from; null: a source not saved yet. */
  stored: { key: string; body: DataSourceBody } | null;
  form: Form;
  /** The places the person has left once: their mistakes show while typing. */
  touched: ReadonlySet<string>;
  /** "Save" was refused, or the source came with a mistake: every mistake shows. */
  attempted: boolean;
}

/** What outlives a change of the section: kept for the source of the builder that is open. */
interface Session {
  open: OpenSource | null;
  /** The sources added since the version the draft stands on, by id with that version. */
  added: Map<string, number>;
}
const sessions = new WeakMap<DraftSource, Session>();

function useSession(source: DraftSource) {
  const [, draw] = useReducer((n: number) => n + 1, 0);
  let session = sessions.get(source);
  if (!session) {
    session = { open: null, added: new Map() };
    sessions.set(source, session);
  }
  const held = session;
  const setOpen = useCallback(
    (change: (open: OpenSource | null) => OpenSource | null) => {
      held.open = change(held.open);
      draw();
    },
    [held],
  );
  return { open: held.open, added: held.added, setOpen };
}

/** The start of the key in the form: a template's own key has none in a workspace. */
const prefixOf = (stored: OpenSource['stored'], prefix: string): string =>
  stored && !stored.key.startsWith(prefix) ? '' : prefix;

const opened = (id: string, stored: OpenSource['stored'], prefix: string): OpenSource => ({
  id,
  stored,
  form: stored ? formOf(stored.key, stored.body, prefix) : newForm(),
  touched: new Set(),
  attempted: false,
});

/** What the form stands for now, whether it differs from what is stored, and every mistake. */
function judge(
  { stored, form }: OpenSource,
  fields: readonly InputField[] | undefined,
  taken: ReadonlySet<string>,
  start: string,
) {
  const prefix = prefixOf(stored, start);
  const read = readInput(form, fields);
  const body = bodyOf(form, stored?.body ?? null, read.input);
  const key = fullKey(form.shortKey, prefix);
  const found: Found[] = [];
  const keyFault = key === stored?.key ? undefined : keyIssue(form.shortKey, taken, prefix);
  if (keyFault) {
    found.push({ place: 'key', code: form.shortKey === '' ? 'required' : keyFault });
  }
  if (read.text) found.push({ place: 'input', code: read.text });
  for (const [name, code] of Object.entries(read.errors)) {
    found.push({ place: `input.${name}`, code });
  }
  const unread = new Set(found.map((f) => f.place));
  for (const m of mistakesOf(body)) {
    // The value under a text that cannot be read is the stored one: not what is seen.
    if (unread.has(m.place) || (read.text && m.place.startsWith('input'))) continue;
    const place = m.place.replace(
      /^(params|columns)\.(\d+)/,
      (_all, list: 'params' | 'columns', index: string) =>
        `${list}.${form[list][Number(index)]?.uid}`,
    );
    found.push({ ...m, place });
  }
  const faulty = read.text !== undefined || Object.keys(read.errors).length > 0;
  const dirty = stored
    ? !sameBody(body, stored.body) || key !== stored.key || (form.typed !== null && faulty)
    : !sameBody(body, bodyOf(newForm(), null, {})) || form.shortKey !== '' || form.typed !== null;
  return { body, key, found, dirty };
}

type Ask =
  | { kind: 'leave'; go(): void }
  | { kind: 'delete'; source: SourceView }
  | { kind: 'restore'; source: SourceView };

export function DataSourceEditor() {
  const { t, i18n } = useTranslation('datasources');
  const { store, api, source, features } = useBuilder();
  const prefix = useKeyPrefix();
  const { state, objects, pages, applyOps, setInvalid, invalid } = store;
  const { open, added, setOpen } = useSession(source);
  const { connections, retry } = useConnections(api, features);

  const [focused, setFocused] = useState<string | null>(null);
  /** The rule mistakes that were there when the focus entered a field not left before. */
  const settled = useRef<ReadonlySet<string>>(new Set());
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  /** What was said about the open source: catalog keys, so that they follow the language. */
  const [refusal, setRefusal] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** What happened to a source of the list, or why it did not. */
  const [told, setTold] = useState<{ key: string; name: string; failed: boolean } | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const listHeading = useRef<HTMLHeadingElement>(null);
  const formHeading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<Element | null>(null);
  /** Where the focus goes when the form has opened or closed. */
  const move = useRef<'form' | 'opener' | null>(null);

  const sources = useMemo(() => (state ? sourcesOf(state, objects) : []), [state, objects]);
  const roles = useMemo(
    () => rolesOf(objects).map((r) => ({ id: r.id, key: r.key, name: r.body.name })),
    [objects],
  );
  const lookups = useMemo(() => lookupsOf(objects), [objects]);
  const nameOf = (s: SourceView) => text(s.body.name, i18n.language) || s.key;

  const live = open ? sources.find((s) => s.id === open.id && !s.removed) : undefined;
  const taken = useMemo(
    () => new Set(sources.filter((s) => s.id !== open?.id).map((s) => s.key)),
    [sources, open?.id],
  );
  const fields = useMemo(
    () => (open ? fieldsOf(connections, open.form) : undefined),
    [connections, open],
  );
  const judged = useMemo(
    () => (open ? judge(open, fields, taken, prefix) : null),
    [open, fields, taken, prefix],
  );
  const dirty = judged?.dirty === true;

  // The stored source changed under the form (restored, or the draft discarded or loaded again):
  // an untouched form follows it, a touched one keeps what was typed. Without it an untouched form
  // closes; a touched one is a new source from then on (somebody else deleted it), except for a
  // template's, which only "Restore" brings back.
  useEffect(() => {
    if (!open?.stored) return;
    if (!live) {
      const keeps = dirty && !sources.some((s) => s.id === open.id);
      setOpen((o) => (o && keeps ? { ...o, stored: null } : null));
      // Said in the list, since the form is gone; a delete made here says its own after this.
      if (dirty && !keeps)
        setTold({ key: refusalKey({ code: 'not_found' }), name: '', failed: true });
      return;
    }
    if (live.key === open.stored.key && sameBody(live.body, open.stored.body)) return;
    const stored = { key: live.key, body: live.body };
    setOpen((o) => o && (dirty ? { ...o, stored } : { ...o, ...opened(o.id, stored, prefix) }));
  }, [open, live, sources, dirty, prefix, setOpen]);

  // While the form cannot be saved the builder says so and does not publish, in every section.
  const held = dirty && (judged?.found.length ?? 0) > 0;
  // A discard clears every cause
  useEffect(() => setInvalid(CAUSE, held), [held, invalid, setInvalid]);

  // The form that was opened takes the focus; closed, it gives it back to what opened it.
  const openId = open?.id;
  useEffect(() => {
    const to = move.current;
    move.current = null;
    if (to === 'form' && openId !== undefined) formHeading.current?.focus();
    if (to !== 'opener' || openId !== undefined) return;
    const back = opener.current;
    if (back instanceof HTMLElement && back.isConnected) back.focus();
    else listHeading.current?.focus();
  }, [openId]);

  // "Try again" is gone once the connections are there: the choice it stood over takes the focus.
  const retried = useRef(false);
  const formBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (connections.status === 'failed') retried.current = connections.retrying;
    if (connections.status !== 'ready' || !retried.current) return;
    retried.current = false;
    formBox.current?.querySelector<HTMLElement>('[data-place="connectionKey"] select')?.focus();
  }, [connections]);

  if (!state) return null;

  const mark = (m: Found) => `${m.place}:${m.code}`;
  const fresh = focused !== null && open !== null && !open.touched.has(focused);
  const shown = (judged?.found ?? []).filter((m) => {
    if (open?.attempted || open?.touched.has(m.place)) return true;
    // What two places say to each other shows at both, once the field being typed in was left.
    // An empty head of a CSV column is a field not filled in yet, as every other empty one.
    const empty = m.code === 'pointer_invalid' && open?.form.format === 'csv';
    const between = (isRule(m.code) && !empty) || m.code === 'duplicate_param';
    return between && (!fresh || settled.current.has(mark(m)));
  });

  function change(edit: (form: Form) => Form) {
    setNotice(null);
    setRefusal(null);
    setOpen((o) => o && { ...o, form: edit(o.form) });
  }

  function show(id: string, stored: OpenSource['stored'], from: Element) {
    opener.current = from;
    move.current = 'form';
    const next = opened(id, stored, prefix);
    const faulty = state?.issues.some(
      (i) => i.path === `objects.${id}` && i.code === 'invalid_data_source',
    );
    setNotice(null);
    setRefusal(null);
    setTold(null);
    setFocused(null);
    setAttempt(0);
    setOpen(() => ({ ...next, attempted: faulty === true }));
  }

  function close() {
    move.current = 'opener';
    setOpen(() => null);
    setNotice(null);
    setRefusal(null);
  }

  /** Does it at once, or asks first when something typed would be lost. */
  const leaving = (go: () => void) => (dirty ? setAsk({ kind: 'leave', go }) : go());

  const add = (from: Element) => leaving(() => show(newId(), null, from));

  /** Stores the form in the draft; false when it was not stored. */
  async function save(): Promise<boolean> {
    if (!open || !judged || busy) return false;
    if (!judged.dirty && open.stored) {
      setNotice('editor.unchanged');
      return true;
    }
    if (judged.found.length > 0) {
      setOpen((o) => o && { ...o, attempted: true });
      setAttempt((n) => n + 1);
      return false;
    }
    const { id, stored, form } = open;
    const { key, body } = judged;
    const version = state?.baseVersion ?? 0;
    setBusy(true);
    setRefusal(null);
    let refused: unknown;
    const ok = await applyOps(saveOps(id, key, body, stored), (error) => {
      refused = error;
    });
    setBusy(false);
    if (!ok) {
      setRefusal(refusalKey(refused));
      setOpen((o) => o && { ...o, attempted: true });
      return false;
    }
    if (!stored) added.set(id, version);
    setNotice('editor.saved');
    // What was typed while the draft was being written stays typed.
    setOpen((o) =>
      o?.id !== id
        ? o
        : {
            ...o,
            stored: { key, body },
            attempted: false,
            touched: new Set(),
            form: o.form === form ? formOf(key, body, prefix) : o.form,
          },
    );
    return true;
  }

  /** Deletes or restores a source; the question stays open until the draft took it. */
  async function act(kind: 'delete' | 'restore', of: SourceView) {
    if (busy) return;
    setBusy(true);
    setRefusal(null);
    setTold(null);
    let refused: unknown;
    const ok = await applyOps(
      [{ op: kind === 'delete' ? 'remove' : 'restore', id: of.id }],
      (e) => {
        refused = e;
      },
    );
    setBusy(false);
    if (!ok) {
      setTold({ key: refusalKey(refused), name: '', failed: true });
      return;
    }
    if (kind === 'delete') setOpen((o) => (o?.id === of.id ? null : o));
    setAsk(null);
    setTold({
      key: kind === 'delete' ? 'editor.deleted' : 'editor.restored',
      name: nameOf(of),
      failed: false,
    });
    // The button is gone with what it did; from a dialog the focus comes back by itself.
    if (ask === null) listHeading.current?.focus();
  }

  const who = (s: SourceView) =>
    (s.body.roles ?? [])
      .map((id) => {
        const role = roles.find((r) => r.id === id);
        return role ? text(role.name, i18n.language) || role.key : t('editor.unknown', { key: id });
      })
      .join(', ') || t('editor.everybody');
  const ready = connections.status === 'ready' ? connections : undefined;
  const connectionOf = (s: SourceView) => ready?.items.find((c) => c.key === s.body.connectionKey);
  const operationOf = (s: SourceView) => {
    const operation = typeOf(ready?.types, connectionOf(s))?.operations.find(
      (o) => o.key === s.body.operation,
    );
    return operation ? t(operation.labelKey) : s.body.operation;
  };
  /** Not in any published version yet, as far as this builder has seen it being added. */
  const unpublished = (id: string) => added.get(id) === state.baseVersion;
  const using = ask?.kind === 'delete' ? pagesUsing(pages, ask.source.id) : [];
  const usedOnId = useId();

  return (
    <FormLookupsProvider lookups={lookups}>
      <div data-slot="data-source-editor" className="flex flex-wrap items-start gap-6">
        <section
          aria-labelledby="data-sources-title"
          style={LIST_SIZE}
          className="flex min-w-0 flex-col gap-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              ref={listHeading}
              id="data-sources-title"
              tabIndex={-1}
              className="m-0 text-base font-bold outline-none"
            >
              {t('editor.title')}
            </h2>
            {sources.length > 0 ? (
              <Button type="button" size="sm" onClick={(e) => add(e.currentTarget)}>
                {t('editor.add')}
              </Button>
            ) : null}
          </div>
          {told?.failed && ask === null ? (
            <Alert variant="destructive">
              <AlertDescription>{t(told.key)}</AlertDescription>
            </Alert>
          ) : null}
          <p role="status" className="m-0 text-sm empty:hidden">
            {told && !told.failed ? t(told.key, { name: told.name }) : null}
          </p>
          {sources.length === 0 ? (
            <div
              data-slot="data-sources-empty"
              className="flex flex-col items-start gap-4 rounded-xl border bg-card p-6"
            >
              <p className="m-0 text-sm text-muted-foreground">{t('editor.empty')}</p>
              <Button type="button" onClick={(e) => add(e.currentTarget)}>
                {t('editor.add')}
              </Button>
            </div>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {sources.map((s) => (
                <li
                  key={s.id}
                  data-slot="data-source-card"
                  data-source-key={s.key}
                  aria-current={s.id === open?.id ? 'true' : undefined}
                  className={cn(
                    'flex min-w-0 flex-col gap-1.5 rounded-xl border bg-card px-4 py-3',
                    s.id === open?.id && 'border-primary',
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 break-words font-bold">{nameOf(s)}</span>
                    {s.removed ? <Badge variant="outline">{t('editor.removed')}</Badge> : null}
                  </div>
                  <code className="break-all text-sm text-muted-foreground">{s.key}</code>
                  {s.removed ? null : (
                    <>
                      <p className="m-0 break-words text-sm text-muted-foreground">
                        {t('editor.from', {
                          connection: connectionOf(s)?.name ?? s.body.connectionKey,
                          operation: operationOf(s),
                        })}
                      </p>
                      <p className="m-0 break-words text-sm text-muted-foreground">
                        {t('editor.columnCount', { count: s.body.columns.length })}
                      </p>
                      <p className="m-0 break-words text-sm text-muted-foreground">
                        {t('editor.seenBy', { who: who(s) })}
                      </p>
                    </>
                  )}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {s.removed ? null : (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={t('editor.editNamed', { name: nameOf(s) })}
                          onClick={(e) => {
                            const from = e.currentTarget;
                            if (open?.id === s.id) formHeading.current?.focus();
                            else leaving(() => show(s.id, { key: s.key, body: s.body }, from));
                          }}
                        >
                          {t('editor.edit')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={t('editor.deleteNamed', { name: nameOf(s) })}
                          onClick={() => {
                            setTold(null);
                            setAsk({ kind: 'delete', source: s });
                          }}
                        >
                          {t('editor.delete')}
                        </Button>
                      </>
                    )}
                    {s.restorable ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={t('editor.restoreNamed', { name: nameOf(s) })}
                        onClick={() => {
                          setTold(null);
                          // Only a source that was changed has something to lose.
                          if (s.removed) void act('restore', s);
                          else setAsk({ kind: 'restore', source: s });
                        }}
                      >
                        {t('editor.restore')}
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div
          ref={formBox}
          data-slot="data-source-detail"
          style={DETAIL_SIZE}
          className="flex min-w-0 flex-col gap-6"
        >
          {open && judged ? (
            <>
              <SourceForm
                key={open.id}
                form={open.form}
                onChange={change}
                stored={open.stored?.body ?? null}
                keyOpen={!open.stored || unpublished(open.id)}
                prefix={prefixOf(open.stored, prefix)}
                connections={connections}
                onRetry={retry}
                fields={fields}
                roles={roles}
                rolesMax={limitsOf(state).rolesPerItem}
                found={shown}
                title={
                  open.stored
                    ? text(open.stored.body.name, i18n.language) || open.stored.key
                    : t('editor.new')
                }
                heading={formHeading}
                dirty={dirty}
                busy={busy}
                refusal={refusal === null ? null : t(refusal)}
                notice={notice === null ? null : t(notice)}
                attempt={attempt}
                onFocusPlace={(place) => {
                  if (place === focused) return;
                  settled.current = new Set(shown.map(mark));
                  setFocused(place);
                }}
                onLeavePlace={(place) => {
                  setFocused(null);
                  setOpen((o) =>
                    o && !o.touched.has(place)
                      ? { ...o, touched: new Set([...o.touched, place]) }
                      : o,
                  );
                }}
                onSave={() => void save()}
                onClose={() => leaving(close)}
              />
              <TryPanel
                key={`try:${open.id}`}
                id={open.id}
                now={{ key: judged.key, body: judged.body }}
                stored={open.stored}
                dirty={judged.dirty}
                faulty={judged.found.length > 0}
                busy={busy}
                save={save}
              />
            </>
          ) : sources.length > 0 ? (
            <p className="m-0 text-sm text-muted-foreground">{t('editor.chooseSource')}</p>
          ) : null}
        </div>
      </div>

      {ask?.kind === 'leave' ? (
        <Confirm
          title={t('editor.leave.title')}
          text={t('editor.leave.text')}
          confirm={t('editor.leave.confirm')}
          fallback={listHeading}
          onConfirm={() => {
            setAsk(null);
            ask.go();
          }}
          onClose={() => setAsk(null)}
        />
      ) : null}
      {ask?.kind === 'restore' ? (
        <Confirm
          title={t('editor.restoring.title', { name: nameOf(ask.source) })}
          text={t('editor.restoring.text')}
          confirm={t('editor.restore')}
          busy={busy}
          error={told?.failed ? t(told.key) : null}
          fallback={listHeading}
          onConfirm={() => void act('restore', ask.source)}
          onClose={() => setAsk(null)}
        />
      ) : null}
      {ask?.kind === 'delete' ? (
        <Confirm
          title={t('editor.deleting.title', { name: nameOf(ask.source) })}
          text={t(
            ask.source.template
              ? 'editor.deleting.template'
              : prefix === '' || unpublished(ask.source.id)
                ? 'editor.deleting.final'
                : 'editor.deleting.own',
          )}
          confirm={t('editor.delete')}
          busy={busy}
          error={told?.failed ? t(told.key) : null}
          fallback={listHeading}
          onConfirm={() => void act('delete', ask.source)}
          onClose={() => setAsk(null)}
        >
          {using.length > 0 ? (
            <div data-slot="data-source-usage" className="text-sm">
              <p id={usedOnId} className="m-0">
                {t('editor.deleting.usedOn', { count: using.length })}
              </p>
              {/* It takes the focus, so that a long list scrolls by keyboard. */}
              <ul
                aria-labelledby={usedOnId}
                // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling list needs the focus.
                tabIndex={0}
                className="m-0 max-h-60 overflow-y-auto ps-6 wrap-anywhere outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                {using.map((p) => (
                  <li key={p.id}>{text(p.body.title, i18n.language) || p.key}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </Confirm>
      ) : null}
    </FormLookupsProvider>
  );
}

/** The inputs of the form's operation, while the connection and its connector are known. */
function fieldsOf(connections: ConnectionsState, form: Form): readonly InputField[] | undefined {
  if (connections.status !== 'ready') return undefined;
  const connection = connections.items.find((c) => c.key === form.connectionKey);
  return rowOperations(typeOf(connections.types, connection)).find((o) => o.key === form.operation)
    ?.input;
}

/** The catalog key of our text for a refused change; the server's own words are never shown. */
export function refusalKey(error: unknown): string {
  const { code, data } = (error ?? {}) as { code?: unknown; data?: { issues?: unknown } };
  const issues = Array.isArray(data?.issues) ? (data.issues as DraftIssue[]) : [];
  for (const issue of issues) {
    if (issue.code === 'invalid_data_source') {
      return `datasources:editor.issue.${ruleOf(issue) ?? 'other'}`;
    }
  }
  const named = [...issues.map((i) => i.code), code].find((c) => REFUSALS.has(String(c)));
  return `datasources:editor.refused.${named === undefined ? 'other' : String(named)}`;
}
const REFUSALS: ReadonlySet<string> = new Set([
  'duplicate_key',
  'too_large',
  'missing_ref',
  'not_found',
  'feature_off',
  'CONFLICT',
  'FORBIDDEN',
]);
