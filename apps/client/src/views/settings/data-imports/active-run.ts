// The run of an import that is at work, followed in one place: the frame calls `useActiveRun` once and
// hands it on by `ActiveRunContext`; a step reads it with `useRunAtWork` and never asks by itself. So it
// goes on when the person changes the step, and a reload finds the run again in `projects.get`.
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { errorCode, queryClient } from '../../../api';
import type { OwnWork } from '../../../own-api';
import { planKey, projectKey, projectQuery, type Run } from './queries';

/** Queued, running or paused: at most one run of an import is. */
export const isAtWork = ({ state }: Pick<Run, 'state'>): boolean =>
  state === 'queued' || state === 'running' || state === 'paused';

/** The time and whether the tab is seen, so that a test can hold both in its hand. */
export interface Clock {
  now(): number;
  /** Calls `run` once after `ms`; returns the way to take it back. */
  after(ms: number, run: () => void): () => void;
  seen(): boolean;
  /** Calls `changed` whenever the tab is hidden or seen again; returns the way to stop. */
  onSeen(changed: () => void): () => void;
}

export const browserClock: Clock = {
  now: () => Date.now(),
  after: (ms, run) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
  seen: () => document.visibilityState !== 'hidden',
  onSeen: (changed) => {
    document.addEventListener('visibilitychange', changed);
    return () => document.removeEventListener('visibilitychange', changed);
  },
};

const QUICK_MS = 2_000;
const SLOW_MS = 10_000;
/** After this long in one state it is asked at the slow pace. */
const QUICK_FOR_MS = 60_000;

interface Follower {
  /** Asks at once, or as soon as the answer on its way is there; not at all once it has ended. */
  ask(): void;
  /** An answer that came another way (`runs.cancel`). */
  take(run: Run): void;
  stop(): void;
}

/** Asks for a run until it ends, never twice at a time; not while the tab is hidden. */
export function followRun(
  clock: Clock,
  read: () => Promise<Run>,
  told: {
    /** It is still at work. */
    onAnswer(run: Run): void;
    /** It has ended, or is not there any more (null). Told once, and nothing after it. */
    onEnd(run: Run | null): void;
  },
): Follower {
  let since = clock.now();
  let state: Run['state'] | undefined;
  let takeBack: (() => void) | undefined;
  let isAsking = false;
  let isOld = false;
  let hasEnded = false;

  const wait = () => {
    takeBack?.();
    takeBack = undefined;
    if (hasEnded || !clock.seen()) return;
    takeBack = clock.after(clock.now() - since < QUICK_FOR_MS ? QUICK_MS : SLOW_MS, ask);
  };
  const stop = () => {
    hasEnded = true;
    takeBack?.();
    unseen();
  };
  const take = (run: Run) => {
    if (hasEnded) return;
    if (!isAtWork(run)) {
      stop();
      told.onEnd(run);
      return;
    }
    if (state !== undefined && run.state !== state) since = clock.now();
    state = run.state;
    told.onAnswer(run);
  };
  function ask(): void {
    if (hasEnded) return;
    // The answer on its way may be older than what made somebody ask.
    isOld = isAsking;
    if (isAsking) return;
    isAsking = true;
    void read()
      .then(take, (error: unknown) => {
        if (hasEnded) return;
        const code = errorCode(error);
        // Somebody else is signed in, or nobody: nothing of this run is asked for any more.
        if (code === 'UNAUTHENTICATED') stop();
        if (code === 'NOT_FOUND') {
          stop();
          told.onEnd(null);
        }
        // Any other failure is of the moment: it is asked again in its time.
      })
      .finally(() => {
        isAsking = false;
        if (isOld && clock.seen()) ask();
        else wait();
      });
  }
  const unseen = clock.onSeen(() => (clock.seen() ? ask() : wait()));
  wait();
  return { ask, take, stop };
}

export interface ActiveRun {
  /** The run at work as last answered; null while none is. It stays until both keys are read anew. */
  run: Run | null;
  /** How the run that was followed last ended; null while one is at work, and before any was. */
  ended: Run | null;
  /** "Cancel" was sent, and the run has not ended yet. */
  isCancelling: boolean;
  /** Cancels the run at work; throws the refusal. */
  cancel(): Promise<void>;
  /** Lets a paused reading of the files go on; null for a run nothing here can let go on. */
  goOn: (() => Promise<void>) | null;
}

export function useActiveRun(
  projectId: string,
  work: OwnWork,
  clock: Clock = browserClock,
): ActiveRun {
  // The frame reads the import; here is only looked at what it holds.
  const known = useQuery({ ...projectQuery(projectId), enabled: false }, queryClient).data?.runs;
  /** The run that is followed, from its beginning until both keys are read after its end. */
  const [kept, setKept] = useState<Run | null>(null);
  const [ended, setEnded] = useState<Run | null>(null);
  /** The runs seen to end: an answer that still calls one of them at work is an old one. */
  const [over, setOver] = useState<readonly string[]>([]);
  const [cancelled, setCancelled] = useState<string | null>(null);
  const follower = useRef<Follower | null>(null);

  const found = known?.find((r) => isAtWork(r) && !over.includes(r.id));
  const run = kept ?? found ?? null;
  const runId = run?.id;
  const first = useRef(run);
  first.current = run;

  useEffect(() => {
    if (runId === undefined) return;
    setKept(first.current);
    setEnded(null);
    let gone = false;
    const mine = followRun(clock, () => work.api.intake.runs.get({ projectId, runId }), {
      onAnswer: setKept,
      onEnd: (last) => {
        void Promise.all(
          [projectKey(projectId), planKey(projectId)].map((queryKey) =>
            work.cache.invalidateQueries({ queryKey, exact: true }),
          ),
        ).then(() => {
          if (gone) return;
          setOver((ids) => [...ids, runId]);
          setKept(null);
          setCancelled(null);
          setEnded(last);
        });
      },
    });
    follower.current = mine;
    return () => {
      gone = true;
      mine.stop();
      follower.current = null;
    };
  }, [runId, projectId, work, clock]);

  // One that began and ended between two readings of the import was never at work here, so nobody has
  // followed it: what it made is read now, and it is told as any other that has ended.
  const newest = known && (known[0] ?? null);
  const before = useRef<string | null>(undefined);
  useEffect(() => {
    if (newest === undefined) return;
    const last = before.current;
    before.current = newest?.id ?? null;
    if (last === undefined || newest === null || newest.id === last || isAtWork(newest)) return;
    void work.cache.invalidateQueries({ queryKey: planKey(projectId), exact: true }).then(() => {
      // Unless another one has begun meanwhile: then that one is at work.
      if (before.current === newest.id) setEnded(newest);
    });
  }, [newest, projectId, work]);

  // The import was read for another reason, and its run has ended: that is asked for at once.
  const hasEnded = known?.some((r) => r.id === runId && !isAtWork(r)) === true;
  useEffect(() => {
    if (hasEnded) follower.current?.ask();
  }, [hasEnded]);

  const cancel = async () => {
    if (runId === undefined) return;
    setCancelled(runId);
    try {
      follower.current?.take(await work.api.intake.runs.cancel({ projectId, runId }));
    } catch (error) {
      setCancelled(null);
      // What was refused may have been so because the run is another by now.
      follower.current?.ask();
      throw error;
    }
  };
  const goOn = async () => {
    try {
      await work.api.intake.collect.start({ projectId });
    } finally {
      follower.current?.ask();
    }
  };
  return {
    run,
    ended,
    isCancelling: cancelled !== null && cancelled === runId,
    cancel,
    goOn: run?.state === 'paused' && run.kind === 'collect' ? goOn : null,
  };
}

export const ActiveRunContext = createContext<ActiveRun | null>(null);

/** The run at work of the import whose frame this stands in. */
export function useRunAtWork(): ActiveRun {
  const active = useContext(ActiveRunContext);
  if (!active) throw new Error('useRunAtWork stands in the frame of an import');
  return active;
}
