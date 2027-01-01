// The draft as the editors see it: loaded from a `DraftSource`, changed by edits to a page that
// become `DraftOp`s. Edits show at once; a flush sends the changed pages in one `draftApply`
// (typing is debounced, a structural change goes at once), one flush at a time, each with the
// `rev` the one before returned. A refused write reloads the draft and drops the unsent edits; a
// change asked for before that stands on a draft that is gone, and is not sent.
// A page with an invalid edit (settings its block's schema refuses, a half-typed name) is held
// back whole until every such edit on it is valid again or gone: the draft never receives it.
// A proposal of the AI help is bound to the state it was made on: `propose` hands that state out
// as `base`, and `applyProposal` writes only while it is still the state held here.
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  type DraftOp,
  effectiveConfig,
  type LiveObject,
  type PageBody,
} from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { canonicalJson } from '@erp/workflow/canonical';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type DraftIssue,
  type DraftSource,
  type DraftState,
  type Proposal,
  type ProposeRequest,
  sameDocument,
} from './source.ts';
import { isPublishRefusal, onlyOthers } from './workflow-editor/right-words.ts';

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
  /**
   * The page as the editor had it, when `change` gives a whole page made from that: once the page
   * is another one the edit is not taken, because it would undo what came since.
   */
  from?: PageBody;
}

export interface DraftStore {
  status: 'loading' | 'ready' | 'failed';
  state: DraftState | null;
  /** The last problem, as text; cleared by the next successful call. */
  error: string | null;
  /**
   * The issues of the last publish or change the server refused. They stay after the draft is
   * loaded again and go with the next success, and when another version is published. A refusal
   * its own caller says (`onRefused`, a proposal) is not kept here.
   */
  refused: readonly DraftIssue[];
  /**
   * Whether `error` is the word for `refused`: who says those issues itself leaves it out. What a
   * workflow card says of them is never in `error`.
   */
  errorOfRefused: boolean;
  /**
   * The code of that refusal (for `CONFLICT` its `reason`), set and emptied with `refused`;
   * `NETWORK` when no answer came, `UNKNOWN` without a code. `draft_rev` also for a change that was
   * dropped unsent because the draft is another one by now (`error` says so).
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
  /**
   * How many times the draft was discarded. An editor that keeps something half typed of its own
   * drops it when this grows, and shows what is stored.
   */
  discards: number;
  editPage(id: string, change: (body: PageBody) => PageBody | undefined, o?: EditOptions): void;
  /**
   * Sends operations on any object (navigation, record types, fields, roles, new pages) in one
   * `draftApply`, after the page edits that wait. Resolves to false when the draft refused them,
   * or one of the writes before them: they were made on what it held then. The draft is shown as
   * it is then. With `onRefused` the caller gets the error of these operations and says it itself;
   * `error` then only says when unsent page edits went with it. A caller that has no words for it
   * answers `false`, and `error` says it as without `onRefused`. When a write before them was
   * refused, `onRefused` is not called and `error` says why.
   */
  applyOps(ops: DraftOp[], onRefused?: (error: unknown) => unknown): Promise<boolean>;
  /**
   * Asks the source for a proposal: sends the waiting edits, makes sure the state is the stored
   * draft, asks. A `CONFLICT` loads the draft and asks once more; any other error, and a second
   * `CONFLICT`, rejects. Writes nothing of the proposal. `base` is the state it was made on. Edits
   * held back as invalid cannot be sent: the caller does not ask while there are any (`invalid`).
   */
  propose(request: ProposeRequest): Promise<{ proposal: Proposal; base: DraftState }>;
  /**
   * The one way a proposal reaches the draft: applies its operations only on `base`, sending no
   * edit first. `stale`: the draft is another one by now or an edit waits; nothing was written.
   * `refused`: the source refused the operations for another reason, which `error` names.
   */
  applyProposal(p: { ops: DraftOp[]; base: DraftState }): Promise<'applied' | 'stale' | 'refused'>;
  /**
   * Marks a cause of invalid input (or clears it) without an edit. With `pageId`, that page is
   * held back while the cause is invalid. A refused page save and a discard forget every cause
   * (`invalid` is empty then): an editor whose input is still on screen sets its own again.
   */
  setInvalid(source: string, invalid: boolean, pageId?: string): void;
  flush(): Promise<void>;
  publish(note?: string): Promise<boolean>;
  /**
   * Empties `refused`, `refusedCode` and `error`: for a success the store did not make (a rollback).
   */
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
  fieldId?: unknown;
}
/** What an issue means, from the catalog; undefined for one without a text. */
export type IssueText = (issue: RefusalIssue) => string | undefined;

/** What is refused at the draft as at publishing, in the same words: who may hold a role. */
export const ROLE_ISSUES: readonly string[] = ['portal_role_grant', 'audience_changed'];
/** The codes, and the messages of `exceeds_own_rights`, that `builder.publishIssue` has a text for. */
const PUBLISH_ISSUES = ['invalid_formula', 'exceeds_own_rights', ...ROLE_ISSUES];
const NAMED_REFUSALS = [
  'field_shown',
  'field_returning',
  'field_hidden',
  'field_cascades',
  'role_still_held',
];

/**
 * The `IssueText` of a publish or a rollback; `t` translates in the namespace `builder`, and
 * `nameOf` gives the name of an object of the draft. A refusal about a field or a role names it,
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
  if (!NAMED_REFUSALS.includes(message)) return t(`publishIssue.${code}`);
  const id = String(issue.path).replace(/^objects\./, '');
  const name = nameOf(id) ?? id;
  return t(
    `publishIssue.${message}`,
    message.startsWith('role') ? { role: name } : { field: name },
  );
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

/** The issues a refusal names; none for an error of another kind. */
export function refusalIssues(error: unknown): DraftIssue[] {
  const issues = (error as { data?: { issues?: unknown } | null } | null)?.data?.issues;
  if (!Array.isArray(issues)) return [];
  return (issues as (RefusalIssue | null)[]).flatMap((i) =>
    typeof i?.path === 'string' && typeof i.code === 'string'
      ? [
          {
            path: i.path,
            code: i.code,
            ...(typeof i.message === 'string' ? { message: i.message } : {}),
            ...(typeof i.fieldId === 'string' ? { fieldId: i.fieldId } : {}),
          },
        ]
      : [],
  );
}

/** What was refused last, and the text `error` got for it. */
interface Refusal {
  code: string | null;
  issues: readonly DraftIssue[];
  text: string | null;
}

const NOT_REFUSED: Refusal = { code: null, issues: [], text: null };
/** Nobody refused it: the change stood on a draft that is gone and was not sent. */
const MOVED: Refusal = { code: 'draft_rev', issues: [], text: null };

/** What went wrong last: the words of the general line and what was refused, kept together. */
interface Problem {
  error: string | null;
  refusal: Refusal;
}

const NO_PROBLEM: Problem = { error: null, refusal: NOT_REFUSED };

/** The names of what `fetch` throws when no answer came: a lost connection, an abort, a timeout. */
const NO_ANSWER_NAMES: ReadonlySet<unknown> = new Set([
  'TypeError',
  'AbortError',
  'TimeoutError',
  'NetworkError',
]);

/** What a refused call says: its code (a `CONFLICT`'s reason) and the issues it named. */
function refusalOf(error: unknown, text: string | null): Refusal {
  const e = error as { code?: unknown; name?: unknown; data?: { reason?: unknown } } | null;
  const reason = typeof e?.data?.reason === 'string' ? e.data.reason : undefined;
  const code =
    typeof e?.code === 'string'
      ? e.code === 'CONFLICT' && reason
        ? reason
        : e.code
      : NO_ANSWER_NAMES.has(e?.name)
        ? 'NETWORK'
        : 'UNKNOWN';
  return { code, issues: refusalIssues(error), text };
}

/** Whether the source refused because the draft is another one by now. */
function isConflict(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'CONFLICT';
}

/** Whether the source refused because another version is published by now than the one named. */
export function isStaleBase(error: unknown): boolean {
  const { data } = (error ?? {}) as { data?: { reason?: unknown } | null };
  return isConflict(error) && data?.reason === 'stale_base';
}

/**
 * Whether a load brought back exactly the draft already held. The layers count too (a published
 * template version never changes, so its number stands for it): a write answers with the layers it
 * was given, so they can be older than the revision beside them.
 */
function sameState(a: DraftState, b: DraftState): boolean {
  const rest = (s: DraftState) => {
    const layers = s.layers.map((l) => [l.templateId, l.version]);
    return JSON.stringify([s.open, s.baseVersion, s.rev, layers, s.issues, s.limits, s.grants]);
  };
  return rest(a) === rest(b) && sameDocument(a.doc, b.doc);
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
  const [{ error, refusal }, setProblem] = useState<Problem>({
    error: start.error,
    refusal: NOT_REFUSED,
  });
  const [saving, setSaving] = useState(false);
  const [working, setWorking] = useState<ReadonlyMap<string, PageBody>>(new Map());
  const [invalid, setInvalidSet] = useState<ReadonlySet<string>>(new Set());
  const [held, setHeld] = useState<ReadonlySet<string>>(new Set());
  const [discards, setDiscards] = useState(0);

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
  /**
   * Rises when a write is refused, again when the draft loaded after it is there, and when a
   * proposal finds the draft to be another one. What was asked for before a rise is not sent, and
   * no success of something asked for before takes the word of a refusal away.
   */
  const refusals = useRef(0);
  /**
   * Rises when a publish is refused, and again when its words are set. It holds nothing back: the
   * draft is the one it was, so a change made meanwhile is sent.
   */
  const refusedPublishes = useRef(0);
  /** Where the words of refusals stand: a success may clear them only while this is the same. */
  const words = useCallback(() => refusals.current + refusedPublishes.current, []);
  /** Where they stood at the last page edit: its save goes later, and is asked for by the edit. */
  const edited = useRef(0);
  /** The pages of the flush on its way: a load may hold them before the flush has its answer. */
  const sending = useRef<ReadonlyMap<string, PageBody>>(new Map());
  const { t } = useTranslation('builder');
  const moved = useRef('');
  moved.current = t('draftMoved');

  /** Sets the words alone: what was refused stays as it is. */
  const setError = useCallback(
    (words: string | null) => setProblem((p) => ({ ...p, error: words })),
    [],
  );
  /**
   * After a success: the words go with the refusal, else they would stand alone until the draft is
   * loaded, and read as a draft that could not be.
   */
  const forgetRefusal = useCallback(() => setProblem(NO_PROBLEM), []);
  /**
   * Says that unsent changes are gone; with `unlessSaid` only when no problem is said already. The
   * cards of a refused publish stay: they say something else.
   */
  const sayMoved = useCallback((unlessSaid = false) => {
    const objects = liveObjects(stateRef.current);
    setProblem((p) =>
      unlessSaid && p.error !== null
        ? p
        : {
            error: moved.current,
            refusal: isPublishRefusal(p.refusal.issues, objects) ? p.refusal : MOVED,
          },
    );
  }, []);
  /**
   * Says a refusal: what a workflow card says is not said a second time in the line. After a load
   * (`loaded`) what that load said stays when the cards say all of the refusal.
   */
  const sayRefused = useCallback((e: unknown, words?: IssueText, loaded = false) => {
    const left = onlyOthers(e, liveObjects(stateRef.current));
    const text = left === null ? null : describeError(left, words);
    setProblem((p) => ({
      error: text ?? (loaded ? p.error : null),
      refusal: refusalOf(e, text),
    }));
  }, []);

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

  /**
   * Takes in a draft that was loaded. An edit that is not sent yet, typed while it loaded or held
   * back as invalid, stands on its page as it was before. When that page is another one now, the
   * edit would go out under the new revision and undo what somebody else wrote: the edits go, as
   * what the server refused goes, and the answer is true: the caller says so.
   */
  const takeIn = useCallback(
    (loaded: DraftState): boolean => {
      const next = pageBodies(liveObjects(loaded));
      const same = (a: PageBody | undefined, b: PageBody | undefined) =>
        canonicalJson(a ?? null) === canonicalJson(b ?? null);
      const stale = [...workingRef.current.keys()].some((id) => {
        const now = next.get(id);
        const own = sending.current.get(id);
        return !same(baseRef.current.get(id), now) && !(own && same(own, now));
      });
      if (stale) dropEdits();
      adopt(loaded);
      return stale;
    },
    [adopt, dropEdits],
  );

  /** After a refused write: its reason is said (by `say`, when the caller does it), and the draft is shown as it is. */
  const afterRefusal = useCallback(
    async (e: unknown, say?: (error: unknown) => unknown) => {
      refusals.current += 1;
      const said = say !== undefined && say(e) !== false;
      if (!said) {
        // The other texts speak of publishing: such a refusal is said as the server says it.
        sayRefused(e, (issue) =>
          ROLE_ISSUES.includes(String(issue.code))
            ? issueTextRef.current?.(issue, liveObjects(stateRef.current))
            : undefined,
        );
      }
      try {
        const gone = takeIn(await sourceRef.current.load());
        refusals.current += 1;
        // The caller speaks of its own change only, as the cards speak of a workflow only, not of
        // the page edits that went.
        if (gone) sayMoved(!said);
      } catch {
        /* the error above stays */
      }
    },
    [takeIn, sayRefused, sayMoved],
  );

  /** Loads the draft; the word of a refusal after `since` (`words`) stays. */
  const loadNew = useCallback(
    async (since: number) => {
      try {
        const loaded = await sourceRef.current.load();
        // A load that answers after a save is older than what the save returned (the draft's
        // revision only grows): keeping it would make the next save stale, refused, and its edits
        // dropped. React's development double mount starts two loads at once.
        const held = stateRef.current;
        const stale = (!held || loaded.rev >= held.rev) && takeIn(loaded);
        // Judged against a version that is no longer the published one.
        if (held && loaded.baseVersion !== held.baseVersion) {
          setProblem((p) => ({ ...p, refusal: NOT_REFUSED }));
        }
        setStatus('ready');
        if (words() === since) {
          if (stale) sayMoved();
          else setError(null);
        }
      } catch (e) {
        setError(describeError(e));
        setStatus((s) => (s === 'loading' ? 'failed' : s));
      }
    },
    [takeIn, setError, sayMoved, words],
  );
  const reload = useCallback(() => loadNew(words()), [loadNew, words]);

  useEffect(() => {
    if (!preloaded) void reload();
    return () => clearTimeout(timer.current);
  }, [reload, preloaded]);

  const flush = useCallback((): Promise<void> => {
    clearTimeout(timer.current);
    const run = chain.current.then(async () => {
      while (pendingRef.current.size > 0 && stateRef.current) {
        const since = edited.current;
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
        sending.current = new Map(sent);
        try {
          adopt(await sourceRef.current.apply(stateRef.current, ops));
          if (words() === since) setProblem(NO_PROBLEM);
          for (const [id, body] of sent) {
            if (!pendingRef.current.has(id) && workingRef.current.get(id) === body) {
              workingRef.current.delete(id);
            }
          }
          setWorking(new Map(workingRef.current));
        } catch (e) {
          // What the server refused is not kept: the draft is shown as it is.
          sending.current = new Map();
          dropEdits();
          await afterRefusal(e);
        } finally {
          sending.current = new Map();
          setSaving(false);
        }
      }
    });
    chain.current = run.catch(() => undefined);
    return run;
  }, [adopt, dropEdits, afterRefusal, words]);

  const applyOps = useCallback(
    async (ops: DraftOp[], onRefused?: (error: unknown) => unknown): Promise<boolean> => {
      if (ops.length === 0) return true;
      const since = refusals.current;
      const said = words();
      await flush();
      const run = chain.current.then(async () => {
        const now = stateRef.current;
        if (!now) return false;
        if (refusals.current !== since) {
          // Said already, unless the refused write's own caller said it, or nothing was refused.
          sayMoved(true);
          return false;
        }
        setSaving(true);
        try {
          adopt(await sourceRef.current.apply(now, ops));
          if (words() === said) setProblem(NO_PROBLEM);
          return true;
        } catch (e) {
          await afterRefusal(e, onRefused);
          return false;
        } finally {
          setSaving(false);
        }
      });
      chain.current = run.catch(() => undefined);
      return run;
    },
    [adopt, flush, afterRefusal, sayMoved, words],
  );

  /** Runs `work` after every write asked for before it, and before every later one. */
  const inTurn = useCallback(<T>(work: () => Promise<T>): Promise<T> => {
    const run = chain.current.then(work);
    chain.current = run.catch(() => undefined);
    return run;
  }, []);

  /**
   * Loads the draft that was found to be another one. While an edit is unsent the state stays: the
   * edit was made on it, and under the new revision its page would overwrite what somebody else
   * wrote. Its own save is then refused, which drops it, says so and loads the draft (a source
   * without a revision refuses no save: there the edit is written, as every edit is). A draft that
   * turns out unchanged keeps its state object, so a proposal made on it can still be applied.
   */
  const loadAgain = useCallback(async () => {
    if (workingRef.current.size > 0) return;
    const loaded = await sourceRef.current.load();
    const now = stateRef.current;
    if (workingRef.current.size > 0 || !now || loaded.rev < now.rev) return;
    if (sameState(now, loaded)) return;
    // A change that waits its turn was made on the draft before.
    refusals.current += 1;
    adopt(loaded);
  }, [adopt]);

  const propose = useCallback<DraftStore['propose']>(
    async (request) => {
      let refused: DraftState | null = null;
      for (;;) {
        await flush();
        // In turn with the writes; the question itself is not, so edits go on while the AI works.
        const base = await inTurn(async () => {
          const now = stateRef.current;
          if (!now) return null;
          const current = now !== refused && (await sourceRef.current.isCurrent?.(now)) !== false;
          if (!current) await loadAgain();
          return stateRef.current;
        });
        const from = sourceRef.current;
        if (!base || !from.propose) throw new Error('no draft, or a source without proposals');
        try {
          return { proposal: await from.propose(base, request), base };
        } catch (e) {
          if (refused || !isConflict(e)) throw e;
          refused = base;
        }
      }
    },
    [flush, inTurn, loadAgain],
  );

  const applyProposal = useCallback<DraftStore['applyProposal']>(
    ({ ops, base }) => {
      const said = words();
      return inTurn(async () => {
        const stands = () =>
          stateRef.current === base &&
          workingRef.current.size === 0 &&
          invalidRef.current.size === 0;
        if (!stands()) return 'stale';
        const loadQuietly = () => loadAgain().catch(() => undefined);
        setSaving(true);
        try {
          if ((await sourceRef.current.isCurrent?.(base)) === false) {
            await loadQuietly();
            return 'stale';
          }
          // Looked at again: an edit or a load may have come in while the source was asked.
          if (!stands()) return 'stale';
          adopt(await sourceRef.current.apply(base, ops));
          if (words() === said) setProblem(NO_PROBLEM);
          return 'applied';
        } catch (e) {
          const stale = isConflict(e);
          // The whole of it in the words: the proposal's own view says them, and no card does.
          if (!stale) setError(describeError(e));
          await loadQuietly();
          return stale ? 'stale' : 'refused';
        } finally {
          setSaving(false);
        }
      });
    },
    [adopt, inTurn, loadAgain, setError, words],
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
      if (options.from && canonicalJson(options.from) !== canonicalJson(current)) {
        // The caller marks invalid settings before the edit: without an edit nothing is held back.
        if (!workingRef.current.has(id)) {
          for (const [cause, page] of [...heldRef.current])
            if (page === id) setInvalid(cause, false);
        }
        sayMoved(true);
        return;
      }
      const next = change(current);
      if (!next) return;
      workingRef.current.set(id, next);
      setWorking(new Map(workingRef.current));
      const cause = options.source ?? id;
      const valid = options.valid ?? true;
      setInvalid(cause, !valid, id);
      if (!valid) return;
      pendingRef.current.add(id);
      edited.current = words();
      const delay = options.delayMs ?? 0;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), delay);
    },
    [flush, setInvalid, sayMoved, words],
  );

  const publish = useCallback(
    async (note?: string) => {
      const since = refusals.current;
      const said = words();
      await flush();
      const now = stateRef.current;
      // After a refusal the draft is another one than the person saw when they pressed, and what
      // holds publishing was forgotten with a page save: the error stays and they decide again.
      if (!now || refusals.current !== since || invalidRef.current.size > 0) return false;
      try {
        await sourceRef.current.publish(now, note);
      } catch (e) {
        refusedPublishes.current += 1;
        await reload();
        refusedPublishes.current += 1;
        sayRefused(
          e,
          (issue) => issueTextRef.current?.(issue, liveObjects(stateRef.current)),
          true,
        );
        return false;
      }
      // Not when a save was refused meanwhile: the word of that stays.
      if (words() === said) forgetRefusal();
      await loadNew(said);
      return true;
    },
    [flush, reload, loadNew, forgetRefusal, sayRefused, words],
  );

  const discard = useCallback(async () => {
    await chain.current;
    const now = stateRef.current;
    if (!now) return false;
    dropEdits();
    const since = words();
    try {
      const stale = takeIn(await sourceRef.current.discard(now));
      setDiscards((n) => n + 1);
      if (words() === since) {
        setProblem(NO_PROBLEM);
        if (stale) sayMoved();
      }
      return true;
    } catch (e) {
      await reload();
      sayRefused(e);
      return false;
    }
  }, [takeIn, dropEdits, reload, sayMoved, sayRefused, words]);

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
    errorOfRefused: error !== null && error === refusal.text,
    refusedCode: refusal.code,
    objects,
    pages,
    dirty: working.size > 0,
    invalid,
    held,
    saving,
    discards,
    editPage,
    applyOps,
    propose,
    applyProposal,
    setInvalid,
    flush,
    publish,
    forgetRefusal,
    discard,
    reload,
  };
}
