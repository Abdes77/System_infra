// The draft as the editors see it: loaded from a `DraftSource`, changed by edits to a page that
// become `DraftOp`s. Edits show at once; a flush sends the changed pages in one `draftApply`
// (typing is debounced, a structural change goes at once), one flush at a time, each with the
// `rev` the one before returned. A refused write reloads the draft and drops the unsent edits.
// A page with an invalid edit (settings its block's schema refuses, a half-typed name) is held
// back whole until every such edit on it is valid again or gone: the draft never receives it.
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  type DraftOp,
  effectiveConfig,
  type LiveObject,
  type PageBody,
} from '@erp/config';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DraftIssue, DraftSource, DraftState } from './source.ts';
import { onlyOthers } from './workflow-editor/right-words.ts';

export interface PageObject {
  id: string;
  key: string;
  body: PageBody;
}

export interface EditOptions {
  /** Wait this long for more edits before sending; 0 sends at once. */
  delayMs?: number;
  /** False keeps the edit on screen but does not send it (a half-typed name). */
  valid?: boolean;
  /** Names the cause of an invalid edit, so that the cause can clear again. */
  source?: string;
}

export interface DraftStore {
  status: 'loading' | 'ready' | 'failed';
  state: DraftState | null;
  /** The last problem, as text; cleared by the next successful call. */
  error: string | null;
  /**
   * The issues of the last publish or change the server refused; kept after the reload, emptied
   * by the next success.
   */
  refused: readonly DraftIssue[];
  /**
   * The code of that refusal (for `CONFLICT` its `reason`), set and emptied with `refused`;
   * `NETWORK` when no answer came, `UNKNOWN` without a code.
   */
  refusedCode: string | null;
  /** Every live object of the stack under the draft (the pages carry the unsent edits). */
  objects: LiveObject[];
  pages: PageObject[];
  /** Edits that are on screen and not yet in the draft, or that cannot be sent. */
  dirty: boolean;
  /** Causes of edits that cannot be sent yet. */
  invalid: ReadonlySet<string>;
  /** The pages held back because an edit of theirs is invalid. */
  held: ReadonlySet<string>;
  saving: boolean;
  editPage(id: string, change: (body: PageBody) => PageBody | undefined, o?: EditOptions): void;
  /**
   * Sends operations on any object (navigation, record types, fields, roles, new pages) in one
   * `draftApply`, after the page edits that wait. Resolves to false when the draft refused them;
   * the draft is shown as it is then. With `onRefused` the caller gets the error and says it
   * itself; `error` stays as it was.
   */
  applyOps(ops: DraftOp[], onRefused?: (error: unknown) => void): Promise<boolean>;
  /**
   * Marks a cause of invalid input (or clears it) without an edit. With `pageId`, that page is
   * held back while the cause is invalid.
   */
  setInvalid(source: string, invalid: boolean, pageId?: string): void;
  flush(): Promise<void>;
  publish(note?: string): Promise<boolean>;
  /** Empties `refused` and `refusedCode`: for a success the store did not make (a rollback). */
  forgetRefusal(): void;
  discard(): Promise<boolean>;
  reload(): Promise<void>;
}

const EMPTY_DOC: ConfigDoc = { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] };

/** One issue of a refusal, as the server sends it. */
export interface RefusalIssue {
  path?: unknown;
  code?: unknown;
  message?: unknown;
}
/** What an issue means, from the catalog; undefined for one without a text. */
export type IssueText = (issue: RefusalIssue) => string | undefined;

/** The codes, and the messages of `exceeds_own_rights`, that `builder.publishIssue` has a text for. */
const PUBLISH_ISSUES = ['invalid_formula', 'exceeds_own_rights'];
const FIELD_REFUSALS = ['field_shown', 'field_returning', 'field_hidden'];

/**
 * The `IssueText` of a publish or a rollback; `t` translates in the namespace `builder`, and
 * `nameOf` gives the name of an object of the draft. A refusal about a field names that field,
 * which the draft shows anyway, and never what is hidden.
 */
export function publishIssueText(
  t: (key: string, values?: Record<string, string>) => string,
  issue: RefusalIssue,
  nameOf: (id: string) => string | undefined = () => undefined,
): string | undefined {
  const code = String(issue.code);
  if (!PUBLISH_ISSUES.includes(code)) return undefined;
  const message = String(issue.message);
  if (!FIELD_REFUSALS.includes(message)) return t(`publishIssue.${code}`);
  const id = String(issue.path).replace(/^objects\./, '');
  return t(`publishIssue.${message}`, { field: nameOf(id) ?? id });
}

/** The name of a live object in `language`, else in English, else its key. */
export function objectName(
  objects: readonly LiveObject[],
  id: string,
  language: string,
): string | undefined {
  const object = objects.find((o) => o.id === id);
  if (object === undefined) return undefined;
  const { name } = object.body as { name?: Record<string, string> };
  return name?.[language] ?? name?.en ?? object.key;
}

/**
 * An error as one line of text: what its issues mean (`issueText`), each text once, or without
 * such a text the error's own message; then the reason or the issues themselves.
 */
export function describeError(error: unknown, issueText?: IssueText): string {
  const e = error as { message?: unknown; data?: { issues?: unknown; reason?: unknown } } | null;
  const message = typeof e?.message === 'string' ? e.message : String(error);
  const found = Array.isArray(e?.data?.issues) ? (e.data.issues as RefusalIssue[]) : [];
  const issues = found
    .map((i) => {
      // The message of `feature_off` is the feature key the change needs.
      const key = i.code === 'feature_off' && typeof i.message === 'string' ? i.message : '';
      return `${String(i.path)}: ${String(i.code)}${key ? ` ${key}` : ''}`;
    })
    .join(', ');
  const texts = new Set(found.flatMap((i) => issueText?.(i) ?? []));
  const reason = typeof e?.data?.reason === 'string' ? e.data.reason : '';
  return (
    [texts.size > 0 ? [...texts].join(' ') : message, reason, issues].filter(Boolean).join(' (') +
    (reason || issues ? ')' : '')
  );
}

interface Refusal {
  code: string | null;
  issues: readonly DraftIssue[];
}

const NOT_REFUSED: Refusal = { code: null, issues: [] };

/** The names of what `fetch` throws when no answer came: a lost connection, an abort, a timeout. */
const NO_ANSWER_NAMES: ReadonlySet<unknown> = new Set([
  'TypeError',
  'AbortError',
  'TimeoutError',
  'NetworkError',
]);

/** What a refused call says: its code (a `CONFLICT`'s reason) and the issues it named. */
function refusalOf(error: unknown): Refusal {
  const e = error as {
    code?: unknown;
    name?: unknown;
    data?: { issues?: unknown; reason?: unknown };
  } | null;
  const reason = typeof e?.data?.reason === 'string' ? e.data.reason : undefined;
  const code =
    typeof e?.code === 'string'
      ? e.code === 'CONFLICT' && reason
        ? reason
        : e.code
      : NO_ANSWER_NAMES.has(e?.name)
        ? 'NETWORK'
        : 'UNKNOWN';
  return { code, issues: Array.isArray(e?.data?.issues) ? (e.data.issues as DraftIssue[]) : [] };
}

/** The live objects of each state, worked out once: `adopt` and the render both need them. */
const liveCache = new WeakMap<DraftState, LiveObject[]>();

/** The live objects of the stack; an unreadable document gives none (the issues say why). */
function liveObjects(state: DraftState | null): LiveObject[] {
  if (!state) return [];
  const known = liveCache.get(state);
  if (known) return known;
  let objects: LiveObject[];
  try {
    objects = effectiveConfig({ layers: state.layers, doc: state.doc ?? EMPTY_DOC }).objects;
  } catch {
    objects = [];
  }
  liveCache.set(state, objects);
  return objects;
}

/** The body of every page among the live objects, by page id: what an edit starts from. */
function pageBodies(live: LiveObject[]): Map<string, PageBody> {
  return new Map(
    live.flatMap((o) => (o.kind === 'page' ? [[o.id, o.body as PageBody] as const] : [])),
  );
}

/** Where the store starts: loading, or ready or failed with what the source was handed. */
function startOf(source: DraftSource): {
  status: DraftStore['status'];
  state: DraftState | null;
  base: Map<string, PageBody>;
  error: string | null;
} {
  if (source.initial) {
    const base = pageBodies(liveObjects(source.initial));
    return { status: 'ready', state: source.initial, base, error: null };
  }
  if (source.initialError !== undefined) {
    return { status: 'failed', state: null, base: new Map(), error: source.initialError };
  }
  return { status: 'loading', state: null, base: new Map(), error: null };
}

export function useDraftStore(
  source: DraftSource,
  issueText?: (issue: RefusalIssue, objects: readonly LiveObject[]) => string | undefined,
): DraftStore {
  // A source handed a loaded draft (or its load error) starts there and loads nothing on mount.
  const [start] = useState(() => startOf(source));
  const preloaded = start.status !== 'loading';
  const [status, setStatus] = useState<DraftStore['status']>(start.status);
  const [state, setState] = useState<DraftState | null>(start.state);
  const [error, setError] = useState<string | null>(start.error);
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<Refusal>(NOT_REFUSED);
  const [working, setWorking] = useState<ReadonlyMap<string, PageBody>>(new Map());
  const [invalid, setInvalidSet] = useState<ReadonlySet<string>>(new Set());
  const [held, setHeld] = useState<ReadonlySet<string>>(new Set());

  const issueTextRef = useRef(issueText);
  issueTextRef.current = issueText;
  const stateRef = useRef<DraftState | null>(start.state);
  /** The page bodies of `stateRef`'s state; only `adopt` (and the start) sets it, with the state. */
  const baseRef = useRef<Map<string, PageBody>>(start.base);
  const workingRef = useRef(new Map<string, PageBody>());
  const pendingRef = useRef(new Set<string>());
  const invalidRef = useRef(new Set<string>());
  /** Cause of an invalid edit -> the page it holds back. */
  const heldRef = useRef(new Map<string, string>());
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const sourceRef = useRef(source);
  sourceRef.current = source;

  const live = useMemo(() => liveObjects(state), [state]);

  const adopt = useCallback((next: DraftState) => {
    stateRef.current = next;
    // The base moves with the state at once, never at a render: a flush that ends drops the saved
    // page from the working edits, and an edit made before React renders the new state (a click
    // the browser delivers first, or a render of a more urgent update that skips this one) would
    // otherwise start from the page before that save and undo it.
    baseRef.current = pageBodies(liveObjects(next));
    setState(next);
  }, []);

  const dropEdits = useCallback(() => {
    clearTimeout(timer.current);
    workingRef.current.clear();
    pendingRef.current.clear();
    invalidRef.current.clear();
    heldRef.current.clear();
    setWorking(new Map());
    setInvalidSet(new Set());
    setHeld(new Set());
  }, []);

  const reload = useCallback(async () => {
    try {
      const loaded = await sourceRef.current.load();
      // A load that answers after a save is older than what the save returned (the draft's
      // revision only grows): keeping it would make the next save stale, refused, and its edits
      // dropped. React's development double mount starts two loads at once.
      const held = stateRef.current;
      if (!held || loaded.rev >= held.rev) adopt(loaded);
      setStatus('ready');
      setError(null);
    } catch (e) {
      setError(describeError(e));
      setStatus((s) => (s === 'loading' ? 'failed' : s));
    }
  }, [adopt]);

  useEffect(() => {
    if (!preloaded) void reload();
    return () => clearTimeout(timer.current);
  }, [reload, preloaded]);

  const flush = useCallback((): Promise<void> => {
    clearTimeout(timer.current);
    const run = chain.current.then(async () => {
      while (pendingRef.current.size > 0 && stateRef.current) {
        // A held page stays pending; it goes with the flush after its edits are valid again.
        const holding = new Set(heldRef.current.values());
        const ready = [...pendingRef.current].filter((id) => !holding.has(id));
        if (ready.length === 0) break;
        const sent = ready.flatMap((id) => {
          const body = workingRef.current.get(id);
          return body ? [[id, body] as const] : [];
        });
        for (const id of ready) pendingRef.current.delete(id);
        const ops: DraftOp[] = sent.map(([id, body]) => ({ op: 'update', id, body }));
        if (ops.length === 0) break;
        setSaving(true);
        try {
          adopt(await sourceRef.current.apply(stateRef.current, ops));
          setError(null);
          setRefusal(NOT_REFUSED);
          for (const [id, body] of sent) {
            if (!pendingRef.current.has(id) && workingRef.current.get(id) === body) {
              workingRef.current.delete(id);
            }
          }
          setWorking(new Map(workingRef.current));
        } catch (e) {
          // What the server refused is not kept: the draft is shown as it is.
          dropEdits();
          setError(describeError(e));
          setRefusal(refusalOf(e));
          try {
            adopt(await sourceRef.current.load());
          } catch {
            /* the error above stays */
          }
        } finally {
          setSaving(false);
        }
      }
    });
    chain.current = run.catch(() => undefined);
    return run;
  }, [adopt, dropEdits]);

  const applyOps = useCallback(
    async (ops: DraftOp[], onRefused?: (error: unknown) => void): Promise<boolean> => {
      if (ops.length === 0) return true;
      await flush();
      const run = chain.current.then(async () => {
        const now = stateRef.current;
        if (!now) return false;
        setSaving(true);
        try {
          adopt(await sourceRef.current.apply(now, ops));
          setError(null);
          setRefusal(NOT_REFUSED);
          return true;
        } catch (e) {
          if (onRefused) onRefused(e);
          else {
            const left = onlyOthers(e, liveObjects(now));
            setError(left === null ? null : describeError(left));
            setRefusal(refusalOf(e));
          }
          try {
            adopt(await sourceRef.current.load());
          } catch {
            /* the error above stays */
          }
          return false;
        } finally {
          setSaving(false);
        }
      });
      chain.current = run.catch(() => undefined);
      return run;
    },
    [adopt, flush],
  );

  const setInvalid = useCallback(
    (cause: string, flag: boolean, pageId?: string) => {
      const holds = heldRef.current;
      const wasHeld = holds.size;
      if (flag && pageId) holds.set(cause, pageId);
      if (!flag) holds.delete(cause);
      if (holds.size !== wasHeld || (flag && pageId)) setHeld(new Set(holds.values()));
      // A page that is no longer held goes out with the next flush.
      if (holds.size < wasHeld && pendingRef.current.size > 0) {
        clearTimeout(timer.current);
        timer.current = setTimeout(() => void flush(), 0);
      }
      const set = invalidRef.current;
      if (flag === set.has(cause)) return;
      if (flag) set.add(cause);
      else set.delete(cause);
      setInvalidSet(new Set(set));
    },
    [flush],
  );

  const editPage = useCallback<DraftStore['editPage']>(
    (id, change, options = {}) => {
      const current = workingRef.current.get(id) ?? baseRef.current.get(id);
      if (!current) return;
      const next = change(current);
      if (!next) return;
      workingRef.current.set(id, next);
      setWorking(new Map(workingRef.current));
      const cause = options.source ?? id;
      const valid = options.valid ?? true;
      setInvalid(cause, !valid, id);
      if (!valid) return;
      pendingRef.current.add(id);
      const delay = options.delayMs ?? 0;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), delay);
    },
    [flush, setInvalid],
  );

  const publish = useCallback(
    async (note?: string) => {
      await flush();
      const now = stateRef.current;
      if (!now || invalidRef.current.size > 0) return false;
      try {
        await sourceRef.current.publish(now, note);
      } catch (e) {
        await reload();
        // What a workflow card says is not said a second time in the line.
        const left = onlyOthers(e, liveObjects(stateRef.current));
        if (left !== null) {
          setError(
            describeError(left, (issue) =>
              issueTextRef.current?.(issue, liveObjects(stateRef.current)),
            ),
          );
        }
        setRefusal(refusalOf(e));
        return false;
      }
      setRefusal(NOT_REFUSED);
      await reload();
      return true;
    },
    [flush, reload],
  );

  const discard = useCallback(async () => {
    await chain.current;
    const now = stateRef.current;
    if (!now) return false;
    dropEdits();
    try {
      adopt(await sourceRef.current.discard(now));
      setError(null);
      setRefusal(NOT_REFUSED);
      return true;
    } catch (e) {
      setError(describeError(e));
      setRefusal(refusalOf(e));
      await reload();
      return false;
    }
  }, [adopt, dropEdits, reload]);

  const objects = useMemo(
    () =>
      live.map((o) => {
        const edited = o.kind === 'page' ? working.get(o.id) : undefined;
        return edited ? ({ ...o, body: edited } as LiveObject) : o;
      }),
    [live, working],
  );
  const pages = useMemo(
    () =>
      objects.flatMap((o) =>
        o.kind === 'page' ? [{ id: o.id, key: o.key, body: o.body as PageBody }] : [],
      ),
    [objects],
  );

  return {
    status,
    state,
    error,
    refused: refusal.issues,
    refusedCode: refusal.code,
    objects,
    pages,
    dirty: working.size > 0,
    invalid,
    held,
    saving,
    editPage,
    applyOps,
    setInvalid,
    flush,
    publish,
    forgetRefusal: () => setRefusal(NOT_REFUSED),
    discard,
    reload,
  };
}
