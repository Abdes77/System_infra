import { ChevronDownIcon, ChevronRightIcon, ChevronsUpDownIcon, EllipsisIcon } from 'lucide-react';
import { type ComponentType, type MouseEvent, type ReactNode, Suspense } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '../components/ui/avatar';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../components/ui/collapsible';
import {
  DropdownMenu,
  DropdownMenuContent,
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

export type NavItem = {
  key: string;
  label: string;
  href?: string;
  icon?: ComponentType<{ className?: string }>;
  active?: boolean;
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

/** The bottom bar shows at most this many entries; with more, the last one is "More". */
export const BOTTOM_NAV_MAX = 5;

export type AppShellProps = {
  nav: NavGroup[];
  /** Logo and name at the top of the sidebar. */
  brand?: ReactNode;
  user: ShellUser;
  userMenu?: UserMenuItem[];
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

function NavLeaf({ item, onNavigate }: { item: NavItem; onNavigate?: Navigate }) {
  const Icon = item.icon;
  const follow = useFollow(onNavigate);
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={item.active} tooltip={item.label}>
        <a href={item.href ?? '#'} onClick={follow}>
          {Icon ? <Icon /> : null}
          <span>{item.label}</span>
        </a>
      </SidebarMenuButton>
    </SidebarMenuItem>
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
  const follow = useFollow(onNavigate);
  const open = item.active || item.children?.some((c) => c.active);
  const body = (
    <>
      <CollapsibleTrigger asChild>
        <SidebarMenuButton tooltip={item.label}>
          {Icon ? <Icon /> : null}
          <span>{item.label}</span>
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
                <SidebarMenuSubButton asChild isActive={child.active}>
                  <a href={child.href ?? '#'} onClick={follow}>
                    <span>{child.label}</span>
                  </a>
                </SidebarMenuSubButton>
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

/** An entry of a top-bar menu: a link, or a sub-menu for a nested branch. */
function TopMenuEntry({ item, onNavigate }: { item: NavItem; onNavigate?: Navigate }) {
  const Icon = item.icon;
  const follow = useFollow(onNavigate);
  if (item.children?.length) {
    return (
      <DropdownMenuSub>
        {/* The trigger's own chevron (its last child) points to where the sub-menu opens. */}
        <DropdownMenuSubTrigger
          data-active={holdsActive(item) || undefined}
          className="rtl:[&>svg:last-child]:rotate-180"
        >
          {Icon ? <Icon /> : null}
          <span>{item.label}</span>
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
  return (
    <DropdownMenuItem asChild className="data-[active=true]:font-semibold">
      <a
        href={item.href ?? '#'}
        aria-current={item.active ? 'page' : undefined}
        data-active={item.active || undefined}
        onClick={follow}
      >
        {Icon ? <Icon /> : null}
        <span>{item.label}</span>
      </a>
    </DropdownMenuItem>
  );
}

const topEntryClass =
  'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium outline-hidden hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring data-[active=true]:bg-accent data-[active=true]:text-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0';

/** A top-level entry of the bar: a link, or a button opening a menu of the branch's children. */
function TopNavEntry({ item, onNavigate }: { item: NavItem; onNavigate?: Navigate }) {
  const Icon = item.icon;
  const follow = useFollow(onNavigate);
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
        <span>{item.label}</span>
      </a>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger data-active={holdsActive(item) || undefined} className={topEntryClass}>
        {Icon ? <Icon /> : null}
        <span>{item.label}</span>
        <ChevronDownIcon className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-48">
        {item.children.map((child) => (
          <TopMenuEntry key={child.key} item={child} onNavigate={onNavigate} />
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
  'flex w-full min-w-0 items-center justify-center rounded-md font-medium outline-hidden hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground [&_svg]:size-5 [&_svg]:shrink-0';
/** On a phone: the icon over the label. In the floating bar of a wide window: side by side. */
const bottomEntryShape = {
  stacked: 'flex-col gap-1 px-1 py-1.5 text-xs',
  inline: 'gap-2 px-3 py-2 text-sm',
};

/** The entry's icon, or its first letter in a frame when it has none. */
function BottomNavIcon({ item }: { item: NavItem }) {
  const Icon = item.icon;
  if (Icon) return <Icon />;
  return (
    <span
      aria-hidden="true"
      className="flex size-5 shrink-0 items-center justify-center rounded-sm border border-current/40 text-[0.625rem] leading-none font-semibold uppercase"
    >
      {[...item.label.trim()][0] ?? ''}
    </span>
  );
}

/** One entry of the bottom bar: a link, or a button opening a menu of the branch's entries. */
function BottomNavEntry({
  item,
  shape,
  onNavigate,
}: {
  item: NavItem;
  shape: keyof typeof bottomEntryShape;
  onNavigate?: Navigate;
}) {
  const follow = useFollow(onNavigate);
  const className = cn(bottomEntryClass, bottomEntryShape[shape]);
  const body = (
    <>
      <BottomNavIcon item={item} />
      <span className="max-w-full truncate">{item.label}</span>
    </>
  );
  if (!item.children?.length) {
    return (
      <a
        href={item.href ?? '#'}
        aria-current={item.active ? 'page' : undefined}
        data-active={item.active || undefined}
        className={className}
        onClick={follow}
      >
        {body}
      </a>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger data-active={holdsActive(item) || undefined} className={className}>
        {body}
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="center" className="min-w-48">
        {item.children.map((child) => (
          <TopMenuEntry key={child.key} item={child} onNavigate={onNavigate} />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The navigation as a bar at the bottom: attached to the edge on a phone, floating and centred
 * under the content in a wide window. It shows the first entries of the navigation, at most
 * `BOTTOM_NAV_MAX`; when there are more, the last place is a menu of the others.
 */
function BottomNav({
  nav,
  floating,
  label,
  moreLabel,
  onNavigate,
}: {
  nav: NavGroup[];
  floating: boolean;
  label?: string;
  moreLabel?: string;
  onNavigate?: Navigate;
}) {
  const items = nav.flatMap((group) => group.items);
  if (items.length === 0) return null;
  const shown = items.length > BOTTOM_NAV_MAX ? items.slice(0, BOTTOM_NAV_MAX - 1) : items;
  const rest = items.slice(shown.length);
  const shape = floating ? 'inline' : 'stacked';
  return (
    <div
      data-slot="bottom-nav-area"
      className={cn(
        'pointer-events-none sticky bottom-0 z-20 flex justify-center',
        floating ? 'p-4' : '',
      )}
    >
      <nav
        data-slot="bottom-nav"
        data-floating={floating || undefined}
        aria-label={label}
        className={cn(
          'pointer-events-auto bg-sidebar text-sidebar-foreground',
          floating
            ? 'max-w-full rounded-xl border border-sidebar-border p-1 shadow-lg'
            : 'w-full border-t border-sidebar-border px-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))]',
        )}
      >
        <ul className={cn('flex items-stretch gap-1', floating ? '' : 'w-full')}>
          {shown.map((item) => (
            <li key={item.key} className={floating ? 'min-w-0' : 'min-w-0 flex-1'}>
              <BottomNavEntry item={item} shape={shape} onNavigate={onNavigate} />
            </li>
          ))}
          {rest.length ? (
            <li className={floating ? 'min-w-0' : 'min-w-0 flex-1'}>
              <DropdownMenu>
                <DropdownMenuTrigger
                  data-slot="bottom-nav-more"
                  data-active={rest.some(holdsActive) || undefined}
                  className={cn(bottomEntryClass, bottomEntryShape[shape])}
                >
                  <EllipsisIcon />
                  <span className="max-w-full truncate">{moreLabel}</span>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top" align="end" className="min-w-48">
                  {rest.map((item) => (
                    <TopMenuEntry key={item.key} item={item} onNavigate={onNavigate} />
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          ) : null}
        </ul>
      </nav>
    </div>
  );
}

function UserMenu({ user, items }: { user: ShellUser; items: UserMenuItem[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-slot="user-menu"
        className="ms-auto flex items-center gap-2 rounded-md p-1 outline-hidden hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Avatar className="size-8">
          {user.avatarUrl ? <AvatarImage src={user.avatarUrl} alt="" /> : null}
          <AvatarFallback>{initials(user.name)}</AvatarFallback>
        </Avatar>
        <span className="hidden text-start text-sm font-medium sm:block">{user.name}</span>
        <ChevronsUpDownIcon className="size-4 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuLabel className="font-normal">
          <div className="text-sm font-medium">{user.name}</div>
          {user.email ? <div className="text-xs text-muted-foreground">{user.email}</div> : null}
        </DropdownMenuLabel>
        {items.length ? <DropdownMenuSeparator /> : null}
        {items.map((item) => (
          <DropdownMenuItem key={item.key} onSelect={item.onSelect}>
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
 * the bottom bar, or both; without the side navigation the brand moves to the start of the header.
 */
export function AppShell({
  nav,
  brand,
  user,
  userMenu = [],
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
            {brand ? <SidebarHeader>{brand}</SidebarHeader> : null}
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
        {/* `min-w-0` lets the top bar scroll instead of widening the page. */}
        <SidebarInset className={sidebar ? undefined : 'min-w-0'}>
          <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
            {sidebar ? (
              <SidebarTrigger label={toggleLabel} />
            ) : brand ? (
              <div data-slot="top-brand" className="flex shrink-0 items-center">
                {brand}
              </div>
            ) : null}
            {topbar ? <TopNav nav={nav} onNavigate={onNavigate} /> : null}
            {sidebar ? <Separator orientation="vertical" className="h-4" /> : null}
            {headerStart}
            <UserMenu user={user} items={userMenu} />
          </header>
          {/* Content that suspends blanks only the content area: the shell stays drawn. */}
          <main className="flex-1 p-4">
            <Suspense fallback={null}>{children}</Suspense>
          </main>
          {bottom ? (
            <BottomNav
              nav={nav}
              floating={!isMobile}
              label={bottomNavLabel}
              moreLabel={moreLabel}
              onNavigate={onNavigate}
            />
          ) : null}
        </SidebarInset>
      </SidebarProvider>
    </div>
  );
}
