// The way into the AI help: the header's button, the drawer's chunk (loaded when first opened) and
// what outlives the drawer: the words a person typed and the answer. Both belong to the person who
// asked (`me.get`): when another one is signed in, neither stays.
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
  const [answer, setAnswer] = useState<OpenProposal | null>(null);
  const owner = useRef<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);

  /** Takes note of who is signed in; false: another one than before, and all of theirs is gone. */
  const see = useCallback((id: string | null): boolean => {
    if (id === null) return true;
    const before = owner.current;
    owner.current = id;
    if (before === null || before === id) return true;
    setKept(null);
    setAnswer(null);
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
      if (document.visibilityState !== 'hidden') void stillMine();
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

  return {
    answer,
    button: offered ? (
      <Button
        ref={button}
        type="button"
        variant="outline"
        data-slot="assist-open"
        disabled={saving}
        onClick={async () => {
          // What was kept is shown only to the one who typed it: not when it was not known by then
          // who that was.
          const unknown = owner.current === null;
          if (kept || unknown) await stillMine();
          if (unknown && owner.current !== null) setKept(null);
          setDrawer({ Panel });
        }}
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
          returnTo={button}
          onProposal={(p, keep) => {
            setKept(keep);
            setAnswer(p);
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
