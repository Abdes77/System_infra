// The check of a workflow while it is edited (docs/design/part-08.md 4.4): the server's
// `workflows.check`, and where there is none (staff) the same check in the browser, loaded only
// then. It is asked 400 ms after the last change; an answer to an older body is not shown, and a
// body already asked about is not asked again.
import { canonicalJson, type WorkflowIssue, workflowFeatureUnits } from '@erp/workflow';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useBuilder } from '../context.tsx';
import { type WorkflowIssuePlaces, workflowIssuePlaces } from './issues.ts';

export const CHECK_DELAY_MS = 400;

export interface WorkflowCheck {
  /** `checking`: the last change has no answer yet; what was said before stays until it has. */
  state: 'checking' | 'done' | 'failed';
  places: WorkflowIssuePlaces;
  /** The issues at `path`; with `below`, also those under it (`''`: all). */
  at(path: string, options?: { below?: boolean }): WorkflowIssue[];
  /** The feature keys the body needs that are off. */
  features: string[];
  retry(): void;
}

interface Answer {
  issues: WorkflowIssue[];
  /** Null: the browser checked; which keys are off is read from the features of the builder. */
  off: string[] | null;
}

export function useWorkflowCheck(id: string, body: unknown): WorkflowCheck {
  const { api, store, features } = useBuilder();
  const key = `${id} ${canonicalJson(body)}`;
  const latest = useRef({ id, body, api, store });
  latest.current = { id, body, api, store };
  /** What was asked, by body: its answer, or the one on its way. A failed one is dropped. */
  const asked = useRef(new Map<string, Promise<Answer>>());
  const [shown, setShown] = useState<{ key: string; answer: Answer | null } | null>(null);
  const [attempt, setAttempt] = useState(0);

  // `attempt` asks again after a failure; the rest is read when the pause is over.
  useEffect(() => {
    let current = true;
    const show = (request: Promise<Answer>) =>
      request.then(
        (answer) => current && setShown({ key, answer }),
        () => {
          asked.current.delete(key);
          if (current) setShown({ key, answer: null });
        },
      );
    const known = asked.current.get(key);
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (known) void show(known);
    else {
      timer = setTimeout(() => {
        const request = ask(latest.current);
        asked.current.set(key, request);
        void show(request);
      }, CHECK_DELAY_MS);
    }
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key, attempt]);

  const answered = shown?.key === key;
  const state = !answered ? 'checking' : shown.answer === null ? 'failed' : 'done';
  // While a newer body is checked the last answer stays; a failed check marks nothing.
  const answer = shown?.answer ?? null;

  return useMemo(() => {
    const issues = answer?.issues ?? [];
    const units = answer ? workflowFeatureUnits(body) : [];
    const off =
      answer === null
        ? []
        : answer.off !== null
          ? // A key the body no longer needs is not missing, whatever the older answer said.
            answer.off.filter((k) => units.includes(k))
          : features.length === 0
            ? []
            : units.filter((k) => !features.includes(k));
    return {
      state,
      places: workflowIssuePlaces(issues),
      at: (path, options = {}) =>
        issues.filter(
          (i) =>
            i.path === path ||
            (options.below === true && (path === '' || i.path.startsWith(`${path}.`))),
        ),
      features: off,
      retry: () => {
        setShown(null);
        setAttempt((n) => n + 1);
      },
    };
  }, [answer, state, features, body]);
}

async function ask({
  id,
  body,
  api,
  store,
}: {
  id: string;
  body: unknown;
  api: ReturnType<typeof useBuilder>['api'];
  store: ReturnType<typeof useBuilder>['store'];
}): Promise<Answer> {
  if (api.workflows) {
    const { issues, features } = await api.workflows.check({ id, body });
    return { issues, off: features };
  }
  const { browserCheck } = await import('./browser-check.ts');
  if (!store.state) throw new Error('no draft');
  return { issues: browserCheck(store.state, body), off: null };
}

const Context = createContext<WorkflowCheck | null>(null);
export const WorkflowCheckProvider = Context.Provider;

/** The check of the workflow that is open: what the forms of its parts read. */
export function useCheck(): WorkflowCheck {
  const value = useContext(Context);
  if (!value) throw new Error('useCheck must be used inside WorkflowEditor');
  return value;
}

/** The problems at a place of the open workflow (`trigger`, `steps.<id>.subject.en`). */
export function useIssues(path: string, options?: { below?: boolean }): WorkflowIssue[] {
  return useCheck().at(path, options);
}
