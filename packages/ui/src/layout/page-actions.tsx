// The buttons of a page (TUI01S05). A block or a page writes `MainAction` and `PageAction` where it
// has the button; inside the shell the button is drawn at the page's own place for it: at the end
// of the title row (`PageHeader`), or, on a phone, the main one in the bar at the bottom of the
// screen. It is a portal: the button keeps its events, its state and its place in the React tree of
// the block that wrote it. `AppShell` holds the places; nothing here knows a block or a page.
import {
  type ComponentProps,
  type ComponentType,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../components/ui/button';
import { cn } from '../lib/utils';

/** The places a button can move to: the two of the title row, and the phone's bar. */
type Place = 'page' | 'main' | 'bar';

interface PageActions {
  phone: boolean;
  places: Readonly<Partial<Record<Place, HTMLElement | null>>>;
  /** The main button that moves; the others stay where they are written. */
  chosen: string | undefined;
  setPlace(place: Place, element: HTMLElement | null): void;
  /** Notes a mounted main button; `null` when it goes. */
  note(id: string, suggested: boolean | null): void;
}

/** Null outside the shell and inside `InlineActions`: every button stays where it is written. */
const PageActionsContext = createContext<PageActions | null>(null);

interface MountedMain {
  id: string;
  suggested: boolean;
}

/**
 * Which main button moves: the last mounted one that is not `suggested`; else the only suggested
 * one. With two or more suggested ones none does.
 */
function chosenOf(mains: readonly MountedMain[]): string | undefined {
  const own = mains.findLast((main) => !main.suggested);
  return own ? own.id : mains.length === 1 ? mains[0]?.id : undefined;
}

/** Holds the places and the mounted main buttons of the open page; `AppShell` draws it. */
export function PageActionsProvider({ phone, children }: { phone: boolean; children: ReactNode }) {
  const [places, setPlaces] = useState<PageActions['places']>({});
  const [mains, setMains] = useState<readonly MountedMain[]>([]);
  const setPlace = useCallback<PageActions['setPlace']>(
    (place, element) => setPlaces((now) => ({ ...now, [place]: element })),
    [],
  );
  const note = useCallback<PageActions['note']>(
    (id, suggested) =>
      setMains((now) => {
        if (suggested === null) return now.filter((main) => main.id !== id);
        // A button that changes keeps its place in the order.
        return now.some((main) => main.id === id)
          ? now.map((main) => (main.id === id ? { id, suggested } : main))
          : [...now, { id, suggested }];
      }),
    [],
  );
  const chosen = chosenOf(mains);
  const value = useMemo(
    () => ({ phone, places, chosen, setPlace, note }),
    [phone, places, chosen, setPlace, note],
  );
  return <PageActionsContext.Provider value={value}>{children}</PageActionsContext.Provider>;
}

/**
 * Inside it `MainAction` and `PageAction` stay where they are written. For content over the page (a
 * drawer, a window) or that is not the open page (a preview), whose buttons are not the page's.
 */
export function InlineActions({ children }: { children: ReactNode }) {
  return <PageActionsContext.Provider value={null}>{children}</PageActionsContext.Provider>;
}

/** One place for moved buttons. While it is empty it takes no space. */
export function ActionPlace({ place, className }: { place: Place; className?: string }) {
  const setPlace = useContext(PageActionsContext)?.setPlace;
  const ref = useCallback(
    (element: HTMLElement | null) => setPlace?.(place, element),
    [setPlace, place],
  );
  return (
    <div
      ref={ref}
      data-slot={`page-actions-${place}`}
      data-action-place={place}
      className={cn('empty:hidden', className)}
    />
  );
}

export type PageActionProps = ComponentProps<typeof Button> & {
  /** Drawn before the text. Not with `asChild`: there the child draws its own. */
  icon?: ComponentType<{ className?: string }>;
};

export type MainActionProps = PageActionProps & {
  /** A button the page may do without: it moves only while the page has no other main button. */
  suggested?: boolean;
};

/** The button at `target`, or in place without one. */
function MovedButton({
  target,
  movedClass,
  icon: Icon,
  className,
  size,
  children,
  ...props
}: PageActionProps & { target: HTMLElement | null | undefined; movedClass: string }) {
  const button = (
    <Button
      {...props}
      size={target ? 'default' : size}
      // A finger needs 44 px, wherever the button stands on a phone.
      className={cn('max-md:min-h-[2.75rem]', target ? movedClass : className)}
    >
      {Icon ? (
        <>
          <Icon />
          {children}
        </>
      ) : (
        // Alone, so that it can be the one child `asChild` needs.
        children
      )}
    </Button>
  );
  return target ? createPortal(button, target) : button;
}

/**
 * The one main button of a page. On a desktop it stands at the end of the title row, on a phone in
 * the bar at the bottom. Of several mounted at once the last one without `suggested` moves, else
 * the only suggested one; the others stay where they are written, as all do inside `InlineActions`
 * and, on a desktop, on a page without a `PageHeader`.
 *
 * `size` and `className` count only where the button is written. A moved button stands outside its
 * `<form>` in the document: to submit it, give `type="submit"` and `form` (the form's id).
 */
export function MainAction({ suggested = false, ...button }: MainActionProps) {
  const id = useId();
  const page = useContext(PageActionsContext);
  const note = page?.note;
  // Layout effects: the button is at its place before the browser paints.
  useLayoutEffect(() => note?.(id, suggested), [note, id, suggested]);
  useLayoutEffect(() => () => note?.(id, null), [note, id]);
  const target = page?.chosen === id ? page.places[page.phone ? 'bar' : 'main'] : null;
  return (
    <MovedButton
      {...button}
      target={target}
      movedClass={page?.phone ? 'w-full text-base' : 'h-[2.25rem]'}
    />
  );
}

/**
 * A further button of a page ("Download PDF"): in the title row before the main one, on a phone in
 * the row under the title. `size`, `className` and `form` as for `MainAction`.
 */
export function PageAction(button: PageActionProps) {
  const target = useContext(PageActionsContext)?.places.page;
  return <MovedButton variant="outline" {...button} target={target} movedClass="h-[2.25rem]" />;
}
