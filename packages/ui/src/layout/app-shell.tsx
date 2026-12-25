import {
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronsUpDownIcon,
  EllipsisIcon,
  LockIcon,
  SearchIcon,
  SparklesIcon,
  XIcon,
} from 'lucide-react';
import {
  type ComponentType,
  type MouseEvent,
  type ReactNode,
  Suspense,
  useId,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Avatar, AvatarFallback, AvatarImage } from '../components/ui/avatar';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../components/ui/collapsible';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { Separator } from '../components/ui/separator';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from '../components/ui/sidebar';
import { useIsMobile } from '../hooks/use-mobile';
import { cn } from '../lib/utils';
import type { DesignLayout, DesignSidebarVariant } from '../theme/design';
import { type Dir, directionOf, useDesign } from '../theme/theme-provider';
import { inAppHref } from './in-app-link';
import { ActionPlace, PageActionsProvider } from './page-actions';

/** The lock of a module that is not in the plan, for pages that say it beside the menu. */
/** The two pictures of the search in the header, which the app draws (`headerStart`). */
export { LockIcon as NavLockIcon, SearchIcon as HeaderSearchIcon, XIcon as HeaderCloseIcon };

export type NavItem = {
  key: string;
  label: string;
  href?: string;
  icon?: ComponentType<{ className?: string }>;
  active?: boolean;
  /** The small number at the entry, at least 1; `text` says it to screen readers (translated). */
  badge?: { count: number; text: string };
  /** What the entry opens is not in the plan; `text` says so to screen readers (translated). */
  locked?: { text: string };
  /** Nested entries; the item becomes a collapsible group. */
  children?: NavItem[];
};

export type NavGroup = { key: string; label?: string; items: NavItem[] };

export type ShellUser = { name: string; email?: string; avatarUrl?: string };

export type UserMenuItem = { key: string; label: string; onSelect: () => void };

/** The navigation a device class shows: the side menu, the bottom bar, or both. */
export type NavigationMode = 'side' | 'bottom' | 'both';
export const NAVIGATION_MODES: readonly NavigationMode[] = ['side', 'bottom', 'both'];

/** The navigation of each device class; a phone is a window under the sidebar's breakpoint. */
export type ShellNavigation = { desktop: NavigationMode; mobile: NavigationMode };

/** Today's navigation: the side menu on every device. */
export const DEFAULT_SHELL_NAVIGATION: ShellNavigation = Object.freeze({
  desktop: 'side',
  mobile: 'side',
});

/**
 * The free space at the sides of the header, the content and the bottom bar: the mock-ups' padding,
 * or what a notch takes (`viewport-fit=cover`) when that is more. The larger side for both, since a
 * phone held sideways can be held either way up.
 */
const SAFE_GUTTER = {
  header:
    'px-[max(0.75rem,env(safe-area-inset-left,0px),env(safe-area-inset-right,0px))] md:px-[max(1rem,env(safe-area-inset-left,0px),env(safe-area-inset-right,0px))]',
  content:
    'px-[max(1rem,env(safe-area-inset-left,0px),env(safe-area-inset-right,0px))] md:px-[max(2rem,env(safe-area-inset-left,0px),env(safe-area-inset-right,0px))]',
  bar: 'px-[max(0.375rem,env(safe-area-inset-left,0px),env(safe-area-inset-right,0px))]',
  floating: 'px-[max(1rem,env(safe-area-inset-left,0px),env(safe-area-inset-right,0px))]',
};

/** The bottom bar shows at most this many entries; with more, the last one is "More". */
export const BOTTOM_NAV_MAX = 5;

export type AppShellProps = {
  nav: NavGroup[];
  /** Logo and name at the top of the sidebar. */
  brand?: ReactNode;
  user: ShellUser;
  userMenu?: UserMenuItem[];
  /**
   * The button before the account, on every page (its label already translated): a word beside the
   * icon in a wide window, the icon with that name on a phone. No button when absent.
   */
  ask?: { label: string; onSelect: () => void };
  /** Label of the sidebar toggle (already translated). */
  toggleLabel: string;
  /** Title and description of the mobile sidebar sheet, and its close text (already translated). */
  sidebarTitle: string;
  sidebarDescription: string;
  closeLabel: string;
  /** Extra header content, such as breadcrumbs, shown next to the toggle. */
  headerStart?: ReactNode;
  dir?: Dir;
  lang?: string;
  /**
   * `sidebar` (a side column) or `topbar` (the navigation as a bar in the header). The active
   * design's layout (`useDesign()`) when absent.
   */
  layout?: DesignLayout;
  /** How the sidebar of the `sidebar` layout is drawn. The active design's variant when absent. */
  sidebarVariant?: DesignSidebarVariant;
  /**
   * Which navigation each device class shows. `side` is the side menu (the bar in the header for a
   * design with the `topbar` layout), `bottom` the bottom bar. The side menu everywhere when absent.
   */
  navigation?: ShellNavigation;
  /** The name of the bottom bar for assistive technology (already translated). */
  bottomNavLabel?: string;
  /** The text of the bottom bar's last entry when not every entry fits (already translated). */
  moreLabel?: string;
  /**
   * Said after "More" and after a group of the bottom bar when an entry under it has a number
   * (already translated).
   */
  waitingLabel?: string;
  /**
   * Opens a path in the app (the app's router). When given, a click on a sidebar or top-bar entry
   * that `inAppHref` keeps in the app calls it instead of loading the document, and closes the phone
   * sheet; other clicks (modified, new tab, download, other origin) stay with the browser.
   */
  onNavigate?: (href: string) => void;
  children?: ReactNode;
};

type Navigate = AppShellProps['onNavigate'];

/** The click handler of a sidebar or top-bar link: through `onNavigate` when the click stays in the app. */
function useFollow(onNavigate: Navigate) {
  const { setOpenMobile } = useSidebar();
  if (!onNavigate) return undefined;
  return (event: MouseEvent<HTMLAnchorElement>) => {
    const path = inAppHref(event);
    if (path === null) return;
    event.preventDefault();
    onNavigate(path);
    setOpenMobile(false);
  };
}

/**
 * A menu of the shell (the user menu, a menu of the bar, "More"). It is not modal: a modal menu
 * hides the rest of the page from screen readers while its links and buttons still take the focus
 * (axe `aria-hidden-focus`). What a modal menu also did is done here: a layer over the page takes
 * the press outside, so that it opens nothing underneath, and the focus goes back to the button.
 */
function useShellMenu() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return {
    close: () => setOpen(false),
    root: { open, onOpenChange: setOpen, modal: false },
    button,
    content: {
      onCloseAutoFocus: (event: Event) => {
        event.preventDefault();
        button.current?.focus();
      },
    },
    shield: open
      ? createPortal(
          <div
            data-slot="menu-shield"
            aria-hidden="true"
            className="fixed inset-0 z-40 touch-none"
          />,
          document.body,
        )
      : null,
  };
}

/**
 * The state of a menu of links. A menu closes by itself on a click that nothing prevented; a click
 * `onNavigate` takes is prevented, so the menu is closed here.
 */
function useLinkMenu(onNavigate: Navigate) {
  const menu = useShellMenu();
  const follow: Navigate =
    onNavigate &&
    ((href) => {
      menu.close();
      onNavigate(href);
    });
  return { ...menu, follow };
}

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => [...w][0] ?? '')
      .join('')
      .toUpperCase() || '?'
  );
}

/** A number above this reads "99+". */
const BADGE_MAX = 99;

/** The digits on the ground of the side menu and the bottom bar, and on a page or an open menu. */
const badgeGround = {
  sidebar: 'bg-sidebar-foreground text-sidebar',
  page: 'bg-primary text-primary-foreground',
};
type Ground = keyof typeof badgeGround;

/**
 * The label of a locked entry: muted, and at least 4.5:1 on its ground in every design. On the
 * accent ground (the open entry, or the one under the pointer or focus) it has the colour of the
 * row instead: a workspace may set the accent to any colour, and only the row's text follows it.
 */
const onAccent = 'in-[a:is(:hover,:active,:focus,[data-active=true])]:text-inherit';
const lockedLabel: Record<Ground, string> = {
  sidebar: `text-sidebar-foreground/70 ${onAccent}`,
  page: `text-muted-foreground ${onAccent}`,
};

/** The digits of an entry's number; hidden from screen readers, which get `NavWords`. */
function NavBadge({
  badge,
  ground,
  className,
}: {
  badge: NonNullable<NavItem['badge']>;
  ground: Ground;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      data-slot="nav-badge"
      className={cn(
        'inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-xs leading-none font-semibold tabular-nums',
        badgeGround[ground],
        className,
      )}
    >
      {/* Its own direction: right to left the sign would stand before the digits. */}
      <span dir="ltr">{badge.count > BADGE_MAX ? `${BADGE_MAX}+` : badge.count}</span>
    </span>
  );
}

/** What a screen reader says after the label: the words of the lock and of the number. */
function NavWords({ item }: { item: NavItem }) {
  const words = [item.locked?.text, item.badge?.text].filter(Boolean).join(', ');
  return words ? <span className="sr-only">{` ${words}`}</span> : null;
}

/** An entry's label with what stands at the end of its row: the words, the number, the lock. */
function NavLabel({
  item,
  ground,
  badgeClass,
}: {
  item: NavItem;
  ground: Ground;
  badgeClass?: string;
}) {
  return (
    <>
      <span className={cn('min-w-0 flex-1 truncate', item.locked && lockedLabel[ground])}>
        {item.label}
      </span>
      <NavWords item={item} />
      {item.badge ? (
        <NavBadge badge={item.badge} ground={ground} className={cn('ms-auto', badgeClass)} />
      ) : null}
      {item.locked ? (
        <LockIcon
          aria-hidden="true"
          data-slot="nav-lock"
          className="ms-auto size-4 shrink-0 group-data-[collapsible=icon]:hidden"
        />
      ) : null}
    </>
  );
}

/** In the collapsed side menu the number stands at the icon's corner. */
const collapsedBadge =
  'group-data-[collapsible=icon]:absolute group-data-[collapsible=icon]:-end-1 group-data-[collapsible=icon]:-top-1 group-data-[collapsible=icon]:h-4 group-data-[collapsible=icon]:min-w-4 group-data-[collapsible=icon]:px-1 group-data-[collapsible=icon]:text-[0.625rem]';

function NavLeaf({ item, onNavigate }: { item: NavItem; onNavigate?: Navigate }) {
  const Icon = item.icon;
  const follow = useFollow(onNavigate);
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={item.active} tooltip={item.label}>
        <a href={item.href ?? '#'} aria-current={item.active ? 'page' : undefined} onClick={follow}>
          {Icon ? <Icon /> : null}
          <NavLabel item={item} ground="sidebar" badgeClass={collapsedBadge} />
        </a>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

/** A page inside a branch of the side menu. */
function NavSubLeaf({ item, onNavigate }: { item: NavItem; onNavigate?: Navigate }) {
  const Icon = item.icon;
  const follow = useFollow(onNavigate);
  return (
    <SidebarMenuSubButton asChild isActive={item.active}>
      <a href={item.href ?? '#'} aria-current={item.active ? 'page' : undefined} onClick={follow}>
        {Icon ? <Icon /> : null}
        <NavLabel item={item} ground="sidebar" />
      </a>
    </SidebarMenuSubButton>
  );
}

/**
 * A branch that opens and closes. At the top it is a menu item (`<li>`); `nested` (a branch in a
 * sub-list, already inside a `<li>`) it is a plain block, since a `<li>` may not hold a `<li>`.
 */
function NavBranch({
  item,
  nested = false,
  onNavigate,
}: {
  item: NavItem;
  nested?: boolean;
  onNavigate?: Navigate;
}) {
  const Icon = item.icon;
  const open = item.active || item.children?.some((c) => c.active);
  const body = (
    <>
      <CollapsibleTrigger asChild>
        <SidebarMenuButton tooltip={item.label}>
          {Icon ? <Icon /> : null}
          <NavLabel item={item} ground="sidebar" badgeClass={collapsedBadge} />
          <ChevronRightIcon className="ms-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90 rtl:rotate-180 rtl:group-data-[state=open]/collapsible:rotate-90" />
        </SidebarMenuButton>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <SidebarMenuSub>
          {item.children?.map((child) => (
            <SidebarMenuSubItem key={child.key}>
              {child.children?.length ? (
                <NavBranch item={child} nested onNavigate={onNavigate} />
              ) : (
                <NavSubLeaf item={child} onNavigate={onNavigate} />
              )}
            </SidebarMenuSubItem>
          ))}
        </SidebarMenuSub>
      </CollapsibleContent>
    </>
  );
  return nested ? (
    <Collapsible defaultOpen={open} className="group/collapsible">
      {body}
    </Collapsible>
  ) : (
    <Collapsible asChild defaultOpen={open} className="group/collapsible">
      <SidebarMenuItem>{body}</SidebarMenuItem>
    </Collapsible>
  );
}

/** Whether an entry or one of its descendants is the active page. */
function holdsActive(item: NavItem): boolean {
  return Boolean(item.active || item.children?.some(holdsActive));
}

/** Whether an entry under this one has a number. */
function holdsNumber(item: NavItem): boolean {
  return Boolean(item.children?.some((child) => child.badge || holdsNumber(child)));
}

/** A link of an open menu. */
function MenuLink({
  item,
  className,
  depth = 0,
  onNavigate,
}: {
  item: NavItem;
  className?: string;
  /** Levels the row is indented by, 16 px each. */
  depth?: number;
  onNavigate?: Navigate;
}) {
  const Icon = item.icon;
  const follow = useFollow(onNavigate);
  return (
    <DropdownMenuItem asChild className={cn('data-[active=true]:font-semibold', className)}>
      <a
        href={item.href ?? '#'}
        aria-current={item.active ? 'page' : undefined}
        data-active={item.active || undefined}
        style={indent(depth)}
        onClick={follow}
      >
        {Icon ? <Icon className="size-4 text-muted-foreground" /> : null}
        <NavLabel item={item} ground="page" />
      </a>
    </DropdownMenuItem>
  );
}

/** The start padding of a row of the phone's list; none of its own at the first level. */
function indent(depth: number) {
  return depth > 0 ? { paddingInlineStart: `${0.5 + depth}rem` } : undefined;
}

/**
 * Entries as one list with every level open, for a phone: a branch is a heading with its entries
 * under it, a branch inside it is indented. Nothing flies out at the side.
 */
function MenuList({
  items,
  depth = 0,
  onNavigate,
}: {
  items: NavItem[];
  depth?: number;
  onNavigate?: Navigate;
}) {
  return items.map((item) =>
    item.children?.length ? (
      <MenuListGroup key={item.key} item={item} depth={depth} onNavigate={onNavigate} />
    ) : (
      <MenuLink
        key={item.key}
        item={item}
        depth={depth}
        className="min-h-[2.75rem] text-base"
        onNavigate={onNavigate}
      />
    ),
  );
}

function MenuListGroup({
  item,
  depth,
  onNavigate,
}: {
  item: NavItem;
  depth: number;
  onNavigate?: Navigate;
}) {
  const id = useId();
  return (
    <DropdownMenuGroup
      aria-labelledby={id}
      className="not-last:mb-1 not-last:border-b not-last:pb-1"
    >
      <DropdownMenuLabel
        id={id}
        className="text-xs font-semibold text-muted-foreground"
        style={indent(depth)}
      >
        {item.label}
      </DropdownMenuLabel>
      {item.children?.map((child) => (
        <MenuList
          key={child.key}
          items={[child]}
          depth={child.children?.length ? depth + 1 : depth}
          onNavigate={onNavigate}
        />
      ))}
    </DropdownMenuGroup>
  );
}

/** An entry of a menu in a wide window: a link, or a sub-menu for a nested branch. */
function TopMenuEntry({ item, onNavigate }: { item: NavItem; onNavigate?: Navigate }) {
  const Icon = item.icon;
  if (item.children?.length) {
    return (
      <DropdownMenuSub>
        {/* The trigger's own chevron (its last child) points to where the sub-menu opens. */}
        <DropdownMenuSubTrigger
          data-active={holdsActive(item) || undefined}
          className="rtl:[&>svg:last-child]:rotate-180"
        >
          {Icon ? <Icon className="size-4 text-muted-foreground" /> : null}
          <NavLabel item={item} ground="page" />
        </DropdownMenuSubTrigger>
        <DropdownMenuPortal>
          <DropdownMenuSubContent>
            {item.children.map((child) => (
              <TopMenuEntry key={child.key} item={child} onNavigate={onNavigate} />
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuPortal>
      </DropdownMenuSub>
    );
  }
  return <MenuLink item={item} onNavigate={onNavigate} />;
}

const topEntryClass =
  'relative inline-flex min-h-[2.75rem] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 md:min-h-0 text-sm font-medium outline-hidden hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring data-[active=true]:bg-accent data-[active=true]:text-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0';

/** A top-level entry of the bar: a link, or a button opening a menu of the branch's children. */
function TopNavEntry({ item, onNavigate }: { item: NavItem; onNavigate?: Navigate }) {
  const Icon = item.icon;
  const follow = useFollow(onNavigate);
  const links = useLinkMenu(onNavigate);
  if (!item.children?.length) {
    return (
      <a
        href={item.href ?? '#'}
        aria-current={item.active ? 'page' : undefined}
        data-active={item.active || undefined}
        className={topEntryClass}
        onClick={follow}
      >
        {Icon ? <Icon /> : null}
        <NavLabel item={item} ground="page" />
      </a>
    );
  }
  return (
    <DropdownMenu {...links.root}>
      {links.shield}
      <DropdownMenuTrigger
        ref={links.button}
        data-active={holdsActive(item) || undefined}
        className={topEntryClass}
      >
        {Icon ? <Icon /> : null}
        <NavLabel item={item} ground="page" />
        <ChevronDownIcon className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent {...links.content} align="start" className="min-w-48">
        {item.children.map((child) => (
          <TopMenuEntry key={child.key} item={child} onNavigate={links.follow} />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The navigation as a horizontal bar; on a narrow screen it scrolls sideways. */
function TopNav({ nav, onNavigate }: { nav: NavGroup[]; onNavigate?: Navigate }) {
  return (
    // `p-0.5` keeps the entries' 2px focus ring inside the scroll box, which clips what overflows.
    <nav data-slot="top-nav" className="min-w-0 flex-1 overflow-x-auto p-0.5">
      <div className="flex w-max items-center gap-1">
        {nav.map((group) => (
          <div key={group.key} className="flex shrink-0 items-center gap-1">
            {group.label ? (
              <span className="px-2 text-xs font-medium text-muted-foreground">{group.label}</span>
            ) : null}
            <ul className="flex items-center gap-1">
              {group.items.map((item) => (
                <li key={item.key} className="shrink-0">
                  <TopNavEntry item={item} onNavigate={onNavigate} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}

const bottomEntryClass =
  'group/bar relative flex w-full min-w-0 items-center justify-center outline-hidden focus-visible:ring-2 focus-visible:ring-sidebar-ring [&_svg]:shrink-0';
/**
 * On a phone the icon stands over the label, in a pill that is filled for the active entry; in the
 * floating bar of a wide window the icon stands beside the label and the whole entry is filled.
 */
const bottomEntryShape = {
  stacked: {
    entry:
      'h-[3.5rem] flex-col gap-1 rounded-md px-0.5 font-medium text-sidebar-foreground/70 text-[0.71875rem] leading-4 data-[active=true]:font-bold data-[active=true]:text-sidebar-foreground',
    icon: 'relative flex h-[1.75rem] w-[3.25rem] shrink-0 items-center justify-center rounded-full group-hover/bar:bg-sidebar-accent group-hover/bar:text-sidebar-accent-foreground group-data-[active=true]/bar:bg-sidebar-accent group-data-[active=true]/bar:text-sidebar-accent-foreground [&>svg]:size-5',
    mark: 'start-[1.875rem] -top-0.5',
  },
  inline: {
    entry:
      'h-11 gap-2 rounded-[0.625rem] px-4 text-sm font-medium text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[active=true]:bg-sidebar-accent data-[active=true]:font-semibold data-[active=true]:text-sidebar-accent-foreground',
    icon: 'relative flex size-5 shrink-0 items-center justify-center [&>svg]:size-4.5',
    // From the icon's end, so that a wide number ("99+") never covers the label beside it.
    mark: '-end-1 -top-2',
  },
};
type BottomShape = keyof typeof bottomEntryShape;

/**
 * The icon of an entry of the bar (its first letter in a frame when it has none) with what stands
 * at it: the number, the lock, or the dot that says something waits under a group.
 */
function BottomNavIcon({
  item,
  shape,
  waiting = false,
}: {
  item: Pick<NavItem, 'label' | 'icon' | 'badge' | 'locked'>;
  shape: BottomShape;
  waiting?: boolean;
}) {
  const Icon = item.icon;
  const { icon, mark } = bottomEntryShape[shape];
  return (
    <span className={icon}>
      {Icon ? (
        <Icon />
      ) : (
        <span
          aria-hidden="true"
          className="flex size-5 shrink-0 items-center justify-center rounded-sm border border-current/40 text-[0.625rem] leading-none font-semibold uppercase"
        >
          {[...item.label.trim()][0] ?? ''}
        </span>
      )}
      {item.badge ? (
        <NavBadge
          badge={item.badge}
          ground="sidebar"
          className={cn('absolute h-4 min-w-4 px-1 text-[0.625rem]', mark)}
        />
      ) : null}
      {item.locked ? (
        <LockIcon
          aria-hidden="true"
          data-slot="nav-lock"
          className={cn('absolute size-3!', mark)}
        />
      ) : null}
      {waiting && !item.badge ? (
        <span
          aria-hidden="true"
          data-slot="nav-dot"
          className={cn('absolute size-2 rounded-full bg-sidebar-foreground', mark, 'top-0')}
        />
      ) : null}
    </span>
  );
}

/** One entry of the bottom bar: a link, or a button opening a menu of the branch's entries. */
function BottomNavEntry({
  item,
  shape,
  waitingLabel,
  onNavigate,
}: {
  item: NavItem;
  shape: BottomShape;
  waitingLabel?: string;
  onNavigate?: Navigate;
}) {
  const follow = useFollow(onNavigate);
  if (item.children?.length) {
    return (
      <BottomNavMenu
        item={item}
        // On a phone the group's name is the heading of its list.
        list={[item]}
        shape={shape}
        waitingLabel={waitingLabel}
        align="center"
        onNavigate={onNavigate}
      />
    );
  }
  return (
    <a
      href={item.href ?? '#'}
      aria-current={item.active ? 'page' : undefined}
      data-active={item.active || undefined}
      className={cn(bottomEntryClass, bottomEntryShape[shape].entry)}
      onClick={follow}
    >
      <BottomNavIcon item={item} shape={shape} />
      <span className="max-w-full truncate">{item.label}</span>
      <NavWords item={item} />
    </a>
  );
}

/** A button of the bottom bar that opens a menu above it: a group, or "More". */
function BottomNavMenu({
  item,
  list,
  shape,
  slot,
  align,
  waitingLabel,
  onNavigate,
}: {
  /** The button; its children are the menu of a wide window. */
  item: NavItem;
  /** What the phone's list shows. */
  list: NavItem[];
  shape: BottomShape;
  slot?: string;
  align: 'center' | 'end';
  waitingLabel?: string;
  onNavigate?: Navigate;
}) {
  const links = useLinkMenu(onNavigate);
  const waiting = holdsNumber(item);
  return (
    <DropdownMenu {...links.root}>
      {links.shield}
      <DropdownMenuTrigger
        ref={links.button}
        {...(slot ? { 'data-slot': slot } : {})}
        data-active={holdsActive(item) || undefined}
        className={cn(bottomEntryClass, bottomEntryShape[shape].entry)}
      >
        <BottomNavIcon item={item} shape={shape} waiting={waiting} />
        <span className="max-w-full truncate">{item.label}</span>
        <NavWords item={item} />
        {waiting && waitingLabel ? <span className="sr-only">{` ${waitingLabel}`}</span> : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        {...links.content}
        side="top"
        align={align}
        collisionPadding={8}
        className={
          shape === 'stacked'
            ? // Never under the notch: the list scrolls inside what is free above the bar.
              'max-h-[calc(var(--radix-dropdown-menu-content-available-height)-env(safe-area-inset-top,0px))] w-[min(20rem,calc(100vw-1rem))]'
            : 'min-w-48'
        }
      >
        {shape === 'stacked' ? (
          <MenuList items={list} onNavigate={links.follow} />
        ) : (
          item.children?.map((child) => (
            <TopMenuEntry key={child.key} item={child} onNavigate={links.follow} />
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The navigation as a bar at the bottom: attached to the edge on a phone, floating and centred
 * under the content in a wide window; the area it stands in is the shell's (`shell-bottom`). It
 * shows the first entries of the navigation, open ones before locked ones, at most
 * `BOTTOM_NAV_MAX`; when there are more, the last place is a menu of the others. On a phone every
 * menu of the bar is one list with all levels open (`MenuList`).
 */
function BottomNav({
  nav,
  floating,
  label,
  moreLabel,
  waitingLabel,
  onNavigate,
}: {
  nav: NavGroup[];
  floating: boolean;
  label?: string;
  moreLabel?: string;
  waitingLabel?: string;
  onNavigate?: Navigate;
}) {
  const all = nav.flatMap((group) => group.items);
  if (all.length === 0) return null;
  const items = [...all.filter((item) => !item.locked), ...all.filter((item) => item.locked)];
  const shown = items.length > BOTTOM_NAV_MAX ? items.slice(0, BOTTOM_NAV_MAX - 1) : items;
  const rest = items.slice(shown.length);
  const shape = floating ? 'inline' : 'stacked';
  // On a phone the entries keep the name of their group: a labelled group is a heading too.
  const restGroups = nav.flatMap(({ key, label: name, items: own }): NavItem[] => {
    const left = own.filter((item) => rest.includes(item));
    return name && left.length ? [{ key, label: name, children: left }] : left;
  });
  return (
    <div
      data-slot="bottom-nav-area"
      className={cn(
        'flex justify-center',
        floating
          ? `pt-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] ${SAFE_GUTTER.floating}`
          : '',
      )}
    >
      <nav
        data-slot="bottom-nav"
        data-floating={floating || undefined}
        aria-label={label}
        className={cn(
          'pointer-events-auto bg-sidebar text-sidebar-foreground',
          floating
            ? 'max-w-full rounded-2xl border border-sidebar-border p-1.5 shadow-lg'
            : `w-full border-t border-sidebar-border pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom,0px))] ${SAFE_GUTTER.bar}`,
        )}
      >
        <ul className={cn('flex items-stretch', floating ? 'gap-1' : 'w-full')}>
          {shown.map((item) => (
            <li key={item.key} className={floating ? 'min-w-0' : 'min-w-0 flex-1'}>
              <BottomNavEntry
                item={item}
                shape={shape}
                waitingLabel={waitingLabel}
                onNavigate={onNavigate}
              />
            </li>
          ))}
          {rest.length ? (
            <li className={floating ? 'min-w-0' : 'min-w-0 flex-1'}>
              <BottomNavMenu
                item={{ key: 'more', label: moreLabel ?? '', icon: EllipsisIcon, children: rest }}
                list={restGroups}
                slot="bottom-nav-more"
                shape={shape}
                waitingLabel={waitingLabel}
                align="end"
                onNavigate={onNavigate}
              />
            </li>
          ) : null}
        </ul>
      </nav>
    </div>
  );
}

/** The "Ask" button: what it opens is over the page (a dialog), so the page stays. */
function AskButton({ label, onSelect }: NonNullable<AppShellProps['ask']>) {
  return (
    <button
      type="button"
      data-slot="ask-button"
      aria-haspopup="dialog"
      onClick={onSelect}
      className="ms-auto flex size-[2.75rem] shrink-0 items-center justify-center gap-2 rounded-md text-sm font-medium outline-hidden hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring md:h-10 md:w-auto md:px-3"
    >
      <SparklesIcon aria-hidden="true" className="size-5 md:size-4" />
      <span className="sr-only md:not-sr-only">{label}</span>
    </button>
  );
}

function UserMenu({ user, items }: { user: ShellUser; items: UserMenuItem[] }) {
  const menu = useShellMenu();
  return (
    <DropdownMenu {...menu.root}>
      {menu.shield}
      <DropdownMenuTrigger
        ref={menu.button}
        data-slot="user-menu"
        // At the end of the header; after "Ask" that button has taken the free space.
        className="ms-auto flex size-[2.75rem] shrink-0 items-center justify-center gap-2 rounded-md p-1 outline-hidden [[data-slot=ask-button]+&]:ms-0 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring md:h-10 md:w-auto"
      >
        <Avatar className="size-[2rem]">
          {user.avatarUrl ? <AvatarImage src={user.avatarUrl} alt="" /> : null}
          <AvatarFallback className="bg-secondary text-xs font-bold text-secondary-foreground">
            {initials(user.name)}
          </AvatarFallback>
        </Avatar>
        {/* On a phone the picture alone, the name for screen readers; a long name is cut off. */}
        <span className="sr-only text-start text-sm font-semibold md:not-sr-only md:max-w-40 md:truncate lg:max-w-64">
          {user.name}
        </span>
        <ChevronsUpDownIcon
          aria-hidden="true"
          className="hidden size-4 text-muted-foreground md:block"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent {...menu.content} align="end" className="min-w-56">
        <DropdownMenuLabel className="font-normal">
          <div className="text-sm font-semibold">{user.name}</div>
          {user.email ? <div className="text-xs text-muted-foreground">{user.email}</div> : null}
        </DropdownMenuLabel>
        {items.length ? <DropdownMenuSeparator /> : null}
        {items.map((item) => (
          <DropdownMenuItem
            key={item.key}
            className="max-md:min-h-[2.75rem]"
            onSelect={item.onSelect}
          >
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Sidebar with nested groups (`layout="sidebar"`) or the navigation as a bar in the header
 * (`layout="topbar"`), the user menu, and the content area. Both layouts keep `SidebarProvider` and
 * `SidebarInset` at the same place in the tree, so a switch never remounts the content.
 * `navigation` chooses, for a phone and for a wider window apart, between that side navigation,
 * the bottom bar, or both; without the side navigation the brand moves to the start of the header,
 * and on a phone, where the side menu is a drawer, it stands there beside the menu button.
 * The shell also holds the places of the page's buttons (`MainAction`, `PageAction`): on a phone the
 * main one stands in a bar above the bottom bar.
 */
export function AppShell({
  nav,
  brand,
  user,
  userMenu = [],
  ask,
  toggleLabel,
  sidebarTitle,
  sidebarDescription,
  closeLabel,
  headerStart,
  dir,
  lang,
  layout,
  sidebarVariant,
  navigation = DEFAULT_SHELL_NAVIGATION,
  bottomNavLabel,
  moreLabel,
  waitingLabel,
  onNavigate,
  children,
}: AppShellProps) {
  const design = useDesign();
  const activeLayout = layout ?? design.layout;
  const activeVariant = sidebarVariant ?? design.sidebarVariant;
  const isMobile = useIsMobile();
  const mode = isMobile ? navigation.mobile : navigation.desktop;
  const side = mode !== 'bottom';
  const bottom = mode !== 'side';
  // The navigation in the header: the pack's top bar, while the side navigation is wanted.
  const topbar = activeLayout === 'topbar' && side;
  // The column at the side: the pack's sidebar, while the side navigation is wanted.
  const sidebar = activeLayout !== 'topbar' && side;
  const activeDir = dir ?? (lang ? directionOf(lang) : 'ltr');
  return (
    <div
      data-slot="app-shell"
      data-layout={activeLayout}
      data-navigation={mode}
      dir={activeDir}
      lang={lang}
      className="contents"
    >
      <PageActionsProvider phone={isMobile}>
        <SidebarProvider>
          {sidebar ? (
            <Sidebar
              collapsible="icon"
              side="start"
              variant={activeVariant}
              mobileTitle={sidebarTitle}
              mobileDescription={sidebarDescription}
              closeLabel={closeLabel}
            >
              {/* As high as the header; on a phone the close button stands at its end. */}
              <SidebarHeader className="h-[3.5rem] shrink-0 justify-center pe-[3.5rem] group-data-[collapsible=icon]:px-1 md:pe-2">
                {brand}
              </SidebarHeader>
              <SidebarContent>
                {nav.map((group) => (
                  <SidebarGroup key={group.key}>
                    {group.label ? <SidebarGroupLabel>{group.label}</SidebarGroupLabel> : null}
                    <SidebarMenu>
                      {group.items.map((item) =>
                        item.children?.length ? (
                          <NavBranch key={item.key} item={item} onNavigate={onNavigate} />
                        ) : (
                          <NavLeaf key={item.key} item={item} onNavigate={onNavigate} />
                        ),
                      )}
                    </SidebarMenu>
                  </SidebarGroup>
                ))}
              </SidebarContent>
              <SidebarRail label={toggleLabel} />
            </Sidebar>
          ) : null}
          {/* `min-w-0`: beside the side menu too, what is wider than the column (the top bar, a
              board, a table) scrolls inside itself instead of widening the page. */}
          <SidebarInset className="min-w-0">
            <header
              className={cn(
                // `relative`: on a phone the open search lies over the whole row.
                'relative flex h-[calc(3.5rem+env(safe-area-inset-top,0px))] shrink-0 items-center gap-1 border-b bg-card text-card-foreground pt-[env(safe-area-inset-top,0px)] md:gap-2',
                SAFE_GUTTER.header,
              )}
            >
              {sidebar ? <SidebarTrigger label={toggleLabel} /> : null}
              {brand && (isMobile || !sidebar) ? (
                // A long name is cut off, so that the account stays on the screen; on a phone the
                // brand keeps enough room to be read when the search asks for the whole row.
                <div
                  data-slot="top-brand"
                  className="flex min-w-[7rem] items-center *:min-w-0 md:-ms-2 md:min-w-0"
                >
                  {brand}
                </div>
              ) : null}
              {topbar ? <TopNav nav={nav} onNavigate={onNavigate} /> : null}
              {topbar ? null : (
                <Separator
                  orientation="vertical"
                  className="hidden data-[orientation=vertical]:h-4 md:block"
                />
              )}
              {headerStart}
              {ask ? <AskButton {...ask} /> : null}
              <UserMenu user={user} items={userMenu} />
            </header>
            {/* Content that suspends blanks only the content area: the shell stays drawn. */}
            <main
              className={cn(
                'flex-1 pt-4 md:pt-8',
                SAFE_GUTTER.content,
                // With a bottom bar, or on a phone the bar of the page's main button, that bar keeps
                // the lower edge free.
                bottom
                  ? 'pb-4 md:pb-8'
                  : '[&:has(+[data-slot=shell-bottom]>[data-slot=page-actions-bar]:not(:empty))]:pb-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] md:pb-[max(2rem,env(safe-area-inset-bottom,0px))]',
              )}
            >
              <Suspense fallback={null}>{children}</Suspense>
            </main>
            {/* One area at the lower edge for both bars. It takes its own room after the content, so
              the last row of the content is never under it. */}
            {isMobile || bottom ? (
              <div data-slot="shell-bottom" className="pointer-events-none sticky bottom-0 z-20">
                {isMobile ? (
                  <ActionPlace
                    place="bar"
                    // Alone at the edge it keeps the safe area free, else the bottom bar does.
                    className={cn(
                      'pointer-events-auto border-t bg-background py-2 last:pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]',
                      SAFE_GUTTER.content,
                    )}
                  />
                ) : null}
                {bottom ? (
                  <BottomNav
                    nav={nav}
                    floating={!isMobile}
                    label={bottomNavLabel}
                    moreLabel={moreLabel}
                    waitingLabel={waitingLabel}
                    onNavigate={onNavigate}
                  />
                ) : null}
              </div>
            ) : null}
          </SidebarInset>
        </SidebarProvider>
      </PageActionsProvider>
    </div>
  );
}
