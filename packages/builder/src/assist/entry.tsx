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
  return (
    <div className="flex flex-col items-start gap-2">
      <NotLoaded />
      <Button type="button" variant="outline" onClick={onDiscard}>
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
  /** The page open in the Pages section. */
  openPageId: string | null;
  texts?: Partial<AssistTexts> | undefined;
}

export function useAssist(entry: AssistEntry) {
  const { api, source, state, features, userId, saving, openPageId, texts } = entry;
  const { t } = useTranslation('builder');
  // The panel's component is picked when the drawer opens: it stays the same while it is open.
  const [drawer, setDrawer] = useState<{ Panel: typeof Panel } | null>(null);
  const [kept, setKept] = useState<KeptRequest | null>(null);
  const [answer, setAnswer] = useState<{
    open: OpenProposal;
    View: typeof View;
    /** A newer answer is another view: it starts anew. */
    n: number;
  } | null>(null);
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
    return false;
  }, []);
  useEffect(() => {
    see(userId);
  }, [see, userId]);

  const stillMine = useCallback(
    async () =>
      see(
        await api.me.get().then(
          (me) => me.user?.id ?? null,
          () => null,
        ),
      ),
    [api, see],
  );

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

  const openDrawer = async () => {
    // What was kept is shown only to the one who typed it: not when it was not known by then who
    // that was.
    if (kept || owner.current === null) await stillMine();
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
          onEdit={() => void openDrawer()}
          onDiscard={() => {
            setAnswer(null);
            button.current?.focus();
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
        disabled={saving}
        onClick={() => void openDrawer()}
      >
        {t('assist.open')}
      </Button>
    ) : null,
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
            setAnswer({ open: p, View, n: answers.current });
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
