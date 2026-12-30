// The way into the AI help: the header's button, the drawer's and the proposal view's chunks (each
// loaded when first needed) and what outlives the drawer: the words a person typed and the answer.
// Both belong to the person who asked (`me.get`): when another one is signed in, neither stays.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import {
  type ComponentType,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { BuilderApi, DraftSource, DraftState } from '../source.ts';
import type { AssistPanelProps, AssistTexts, KeptRequest, OpenProposal } from './AssistPanel.tsx';
import type { ApplyPhase } from './apply.tsx';
import { focusesOf } from './focus.ts';
import type { ProposalViewProps } from './ProposalView.tsx';

/** What is drawn when the drawer's chunk cannot be loaded: the builder around it stays. */
function NotLoaded() {
  const { t } = useTranslation('common');
  return (
    <p role="alert" data-slot="assist-not-loaded" className="text-sm text-destructive">
      {t('serviceUnavailable')}
    </p>
  );
}

const load = () =>
  lazy(async (): Promise<{ default: ComponentType<AssistPanelProps> }> => {
    try {
      return await import('./AssistPanel.tsx');
    } catch {
      // `lazy` keeps what it was answered: the next press asks anew with another one.
      Panel = load();
      return { default: NotLoaded };
    }
  });
let Panel = load();

const loadView = () =>
  lazy(async (): Promise<{ default: ComponentType<ProposalViewProps> }> => {
    try {
      return await import('./ProposalView.tsx');
    } catch {
      View = loadView();
      return { default: ViewNotLoaded };
    }
  });
let View = loadView();

/** The builder is locked while a proposal is open: without its view it can still be dropped. */
function ViewNotLoaded({ onDiscard }: ProposalViewProps) {
  const { t } = useTranslation('builder');
  // The drawer that had the focus is gone, and this is the only thing left to press.
  const discard = useRef<HTMLButtonElement>(null);
  useEffect(() => discard.current?.focus(), []);
  return (
    <div className="flex flex-col items-start gap-2">
      <NotLoaded />
      <Button ref={discard} type="button" variant="outline" onClick={onDiscard}>
        {t('assist.proposal.discard')}
      </Button>
    </div>
  );
}

export interface AssistEntry {
  api: BuilderApi;
  source: DraftSource;
  /** The draft state; null while it loads. */
  state: DraftState | null;
  features: readonly string[];
  /** The signed-in user as `me.get` said when the builder was opened; null: not known. */
  userId: string | null;
  saving: boolean;
  /** The store's last problem. */
  error?: string | null;
  /** Loads the draft again, which clears that problem. */
  reload?(): Promise<void>;
  /** The page open in the Pages section. */
  openPageId: string | null;
  texts?: Partial<AssistTexts> | undefined;
  /** A proposal is in the draft; `firstPageId`: the first page it adds or changes. */
  onApplied?(firstPageId: string | null): void;
}

export function useAssist(entry: AssistEntry) {
  const { api, source, state, features, userId, saving, error = null, reload } = entry;
  const { openPageId, texts, onApplied } = entry;
  const { t } = useTranslation('builder');
  // The panel's component is picked when the drawer opens: it stays the same while it is open.
  const [drawer, setDrawer] = useState<{ Panel: typeof Panel } | null>(null);
  const [kept, setKept] = useState<KeptRequest | null>(null);
  const [answer, setAnswer] = useState<{
    open: OpenProposal;
    View: typeof View;
    /** A newer answer is another view: it starts anew. */
    n: number;
    /** Who asked, as `me.get` said then. */
    userId: string | null;
  } | null>(null);
  const [phase, setPhase] = useState<ApplyPhase>('open');
  const [applied, setApplied] = useState(false);
  const [written, setWritten] = useState(0);
  const answers = useRef(0);
  /** Where the focus goes when the drawer closes: nowhere when the view takes it. */
  const returnTo = useRef<HTMLButtonElement | null>(null);
  const owner = useRef<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);

  /**
   * Takes note of who is signed in; false: another one than before, and all of theirs is gone. What
   * was kept while it was not known who that was goes too: it may be somebody else's.
   */
  const see = useCallback((id: string | null): boolean => {
    if (id === null) return true;
    const before = owner.current;
    owner.current = id;
    if (before === id) return true;
    setKept(null);
    setAnswer(null);
    if (before === null) return true;
    setDrawer(null);
    setApplied(false);
    return false;
  }, []);
  useEffect(() => {
    see(userId);
  }, [see, userId]);

  /** The one signed in now; null: no answer. */
  const signedIn = useCallback(
    () =>
      api.me.get().then(
        (me) => me.user?.id ?? null,
        () => null,
      ),
    [api],
  );
  const stillMine = useCallback(async () => see(await signedIn()), [signedIn, see]);
  /** For a write, no answer is not enough: `null` then, and nothing is sent. */
  const isAsker = async (): Promise<boolean | null> => {
    const id = await signedIn();
    if (id === null) return null;
    if (see(id) && id === answer?.userId) return true;
    setKept(null);
    setAnswer(null);
    return false;
  };

  // Published or discarded: "nobody else sees it" is over.
  useEffect(() => {
    if (state && !state.open) setApplied(false);
  }, [state]);
  // The reason of a refused apply stands in the store until its next successful call. It is about
  // that proposal alone: neither a later one nor an editor stands under it.
  const [said, setSaid] = useState<string | null>(null);
  const applying = answer !== null && phase === 'applying';
  const refused = answer !== null && phase === 'refused';
  useEffect(() => {
    if (refused) setSaid(error);
    // Another save: what it says is its own, in the same words too.
    else if (error === null || (saving && !applying)) setSaid(null);
  }, [refused, applying, error, saving]);

  // After an apply the button is on again only once the store has said that it is done.
  const toButton = useRef(false);
  useEffect(() => {
    if (!toButton.current || saving || answer) return;
    toButton.current = false;
    button.current?.focus();
  });

  // Another one signs in in another tab: asked again as soon as somebody comes back to this one,
  // so that what is on the screen or kept does not wait for the app to notice.
  const holds = drawer !== null || kept !== null || answer !== null;
  useEffect(() => {
    if (!holds) return;
    const back = () => {
      if (document.visibilityState === 'hidden') return;
      const unknown = owner.current === null;
      void stillMine().then(() => {
        // Words in an open drawer that nobody is known to have typed.
        if (unknown && owner.current !== null) setDrawer(null);
      });
    };
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [holds, stillMine]);

  const offered =
    source.propose !== undefined && state !== null && focusesOf(state.grants, features).length > 0;

  const openDrawer = async (words?: string) => {
    // What was kept is shown only to the one who typed it: not when it was not known by then who
    // that was.
    if (kept || owner.current === null) await stillMine();
    if (words !== undefined) {
      setKept((k) => k && { ...k, request: { ...k.request, description: words } });
    }
    setApplied(false);
    returnTo.current = button.current;
    setDrawer({ Panel });
  };

  return {
    /** What takes the place of the open section while a proposal is open; null: none is. */
    proposal: answer ? (
      <Suspense
        fallback={
          <p role="status" className="text-sm text-muted-foreground">
            {t('assist.loading')}
          </p>
        }
      >
        <answer.View
          key={answer.n}
          open={answer.open}
          userId={answer.userId}
          phase={phase}
          onPhase={setPhase}
          isAsker={isAsker}
          onUnsure={() => setWritten((n) => n + 1)}
          onApplied={(firstPageId) => {
            setAnswer(null);
            setKept(null);
            setApplied(true);
            setWritten((n) => n + 1);
            toButton.current = true;
            onApplied?.(firstPageId);
          }}
          onEdit={(words) => void openDrawer(words)}
          onDiscard={() => {
            setAnswer(null);
            button.current?.focus();
            if (error !== null && error === said) void reload?.().then(() => setSaid(null));
          }}
        />
      </Suspense>
    ) : null,
    button: offered ? (
      <Button
        ref={button}
        type="button"
        variant="outline"
        data-slot="assist-open"
        disabled={saving || applying}
        onClick={() => void openDrawer()}
      >
        {t('assist.open')}
      </Button>
    ) : null,
    /** Kept in the page, so that what appears in it is announced. */
    status: offered ? (
      <p
        role="status"
        data-slot="assist-status"
        className={applied ? 'm-0 text-sm text-muted-foreground' : 'sr-only'}
      >
        {applied ? t('assist.applied') : null}
      </p>
    ) : null,
    /**
     * Another number once a proposal is in the draft, or may be: a form of the section that was
     * open behind it still holds what stood there before, and would save that over the proposal.
     */
    written,
    /** The store's error is that of an apply: the view says it, or said it. */
    saysError: applying || refused || (error !== null && error === said),
    // Stays while open even if the button goes (a right taken away): the refusal is said there.
    drawer: drawer ? (
      <Suspense
        fallback={
          <p role="status" className="text-sm text-muted-foreground">
            {t('assist.loading')}
          </p>
        }
      >
        <drawer.Panel
          kept={kept}
          texts={texts}
          openPageId={openPageId}
          stillMine={stillMine}
          returnTo={returnTo}
          onProposal={(p, keep) => {
            returnTo.current = null;
            answers.current += 1;
            setKept(keep);
            setPhase('open');
            setAnswer({ open: p, View, n: answers.current, userId: owner.current });
            setDrawer(null);
          }}
          onClose={(keep) => {
            setKept(keep);
            setDrawer(null);
          }}
        />
      </Suspense>
    ) : null,
  };
}
