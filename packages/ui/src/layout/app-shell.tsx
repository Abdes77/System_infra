import { ChevronDownIcon, ChevronRightIcon, ChevronsUpDownIcon } from 'lucide-react';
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
  onNavigate,
  children,
}: AppShellProps) {
  const design = useDesign();
  const activeLayout = layout ?? design.layout;
  const activeVariant = sidebarVariant ?? design.sidebarVariant;
  const topbar = activeLayout === 'topbar';
  const activeDir = dir ?? (lang ? directionOf(lang) : 'ltr');
  return (
    <div
      data-slot="app-shell"
      data-layout={activeLayout}
      dir={activeDir}
      lang={lang}
      className="contents"
    >
      <SidebarProvider>
        {topbar ? null : (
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
        )}
        {/* `min-w-0` lets the top bar scroll instead of widening the page. */}
        <SidebarInset className={topbar ? 'min-w-0' : undefined}>
          <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
            {topbar ? (
              brand ? (
                <div data-slot="top-brand" className="flex shrink-0 items-center">
                  {brand}
                </div>
              ) : null
            ) : (
              <SidebarTrigger label={toggleLabel} />
            )}
            {topbar ? (
              <TopNav nav={nav} onNavigate={onNavigate} />
            ) : (
              <Separator orientation="vertical" className="h-4" />
            )}
            {headerStart}
            <UserMenu user={user} items={userMenu} />
          </header>
          {/* Content that suspends blanks only the content area: the shell stays drawn. */}
          <main className="flex-1 p-4">
            <Suspense fallback={null}>{children}</Suspense>
          </main>
        </SidebarInset>
      </SidebarProvider>
    </div>
  );
}
