// The icons a menu entry may carry (autobuild/steps/TUI01A-DESIGN.md section 4): the names of
// Lucide's icons in kebab case, as `nav_item.icon` stores them. The server names one on a shell
// entry and the screens draw it, so both share this type; the pictures are in `@erp/ui`
// (`NAV_ICONS`), which has one for every name here. A stored name that is not in this list is no
// error: it has no icon.

export const NAV_ICON_NAMES = [
  // Places and lists
  'home',
  'layout-dashboard',
  'inbox',
  'list',
  'table',
  'folder',
  'folder-open',
  'briefcase',
  'notebook',
  'book-open',
  'star',
  'tag',
  'plus',
  // Work to do
  'check',
  'check-square',
  'clipboard-list',
  'bell',
  'target',
  'ticket',
  // People and companies
  'user',
  'users',
  'users-round',
  'id-card',
  'handshake',
  'building-2',
  'network',
  'graduation-cap',
  // Money
  'banknote',
  'coins',
  'credit-card',
  'receipt',
  'wallet',
  'landmark',
  'calculator',
  'percent',
  // Stock and production
  'package',
  'boxes',
  'warehouse',
  'truck',
  'shopping-cart',
  'store',
  'factory',
  'wrench',
  'car',
  // Calendar and time
  'calendar',
  'calendar-check',
  'calendar-clock',
  'clock',
  'sun',
  'map-pin',
  // Mail and chat
  'mail',
  'send',
  'message-circle',
  'messages-square',
  'bot',
  'sparkles',
  // Posts and adverts
  'share-2',
  'image',
  'pen-line',
  'megaphone',
  // Reports
  'chart-column',
  'chart-line',
  'chart-pie',
  'gauge',
  // Files
  'file',
  'file-text',
  'files',
  'paperclip',
  'download',
  // Workflows and connections
  'workflow',
  'zap',
  'plug',
  'database',
  // Websites
  'globe',
  'layout-template',
  // Settings
  'settings',
  'panel-left',
  'palette',
  'smartphone',
  'shield',
  'key-round',
] as const;

export type NavIconName = (typeof NAV_ICON_NAMES)[number];
