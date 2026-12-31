// The one line a company copies into its website. `snippetOf` alone builds it: it is pasted into
// other people's pages, so every value is escaped for an HTML attribute here and nowhere else.

/** The longest title the chat takes; a longer one it replaces by its own (TUI18S15). */
export const MAX_TITLE = 60;

/** What HTML cannot carry in any form: a parser would read another character back. */
const UNREADABLE = /[\0\u0080-\u009f\p{Cs}]/gu;
/**
 * What ends the attribute or the line, and what cannot be seen in it: the signs of HTML, control
 * and format characters (a mark that turns the direction would also turn the copied line).
 */
const ESCAPED = /[&<>"'\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
const NAMED: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
};

const attribute = (value: string): string =>
  value
    .replace(UNREADABLE, '')
    .replace(ESCAPED, (sign) => NAMED[sign] ?? `&#${sign.codePointAt(0)};`);

/** The line for the website: one script element that loads the chat from the workspace's address. */
export function snippetOf({
  origin,
  key,
  title,
  color,
}: {
  /** The workspace's own address, as `inbox.settings.get` answers it. */
  origin: string;
  /** The channel's public key (`externalId`). */
  key: string;
  title: string;
  /** `#rrggbb`. */
  color: string;
}): string {
  const attributes = [
    ['src', `${origin}/widget/v1/chat.js`],
    ['data-key', key],
    ['data-title', title],
    ['data-color', color],
  ].map(([name, value]) => `${name}="${attribute(value as string)}"`);
  return `<script async ${attributes.join(' ')}></script>`;
}

/** The title a line starts with: the workspace's name, cut to what the chat takes. */
export function firstTitle(name: string): string {
  let title = '';
  for (const sign of name.trim()) {
    if (title.length + sign.length > MAX_TITLE) break;
    title += sign;
  }
  return title;
}

/** A colour of the design, in whatever notation it is written, as the browser paints it. */
function painted(color: string): string | null {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const brush = canvas.getContext('2d');
  if (brush === null) return null;
  brush.fillStyle = color;
  brush.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0] = brush.getImageData(0, 0, 1, 1).data;
  return `#${[red, green, blue].map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The colour a line starts with: the workspace's own main colour, read from the design as it is
 * drawn now. A colour input takes `#rrggbb` only, and so does the chat.
 */
export function firstColor(): string {
  const token = getComputedStyle(document.documentElement).getPropertyValue('--primary').trim();
  const input = document.createElement('input');
  input.type = 'color';
  // Given anything else, the input answers its own default.
  input.value = /^#[0-9a-f]{6}$/i.test(token) ? token : (painted(token) ?? '');
  return input.value;
}
