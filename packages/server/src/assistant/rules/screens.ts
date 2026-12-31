// The rows of `screens` (packages/api-contract/src/contract/screens.ts).
import { defineRules } from './registry.ts';

/**
 * The addresses a share is mailed to: each once, the first spelling, as `shareAddresses` of
 * `../../share/addresses.ts` keeps them (no file here imports from outside). Null for none and
 * for what is no list of texts: the card then treats it as any other member of the input.
 */
function mailedTo(emails: unknown): string[] | null {
  if (!Array.isArray(emails) || !emails.length) return null;
  if (emails.some((each) => typeof each !== 'string')) return null;
  const bySpelling = new Map<string, string>();
  for (const address of emails.map((each: string) => each.trim())) {
    const same = address.toLowerCase();
    if (!bySpelling.has(same)) bySpelling.set(same, address);
  }
  return [...bySpelling.values()];
}

defineRules('screens', {
  // A block or a filter of the screen can hold the id of a record, a filter's without its type.
  check: {
    class: 'read',
    about: 'Cuts a screen made of blocks to what the user may see now. Nothing is stored.',
    words: ['view', 'dashboard', 'blocks', 'layout'],
    grounds: 'overflow',
  },
  share: {
    class: 'always',
    about:
      'Shares a screen as a link for members, or mails it as a link or a PDF copy to addresses.',
    repeat: 'command',
    words: ['send', 'link', 'pdf', 'email', 'dashboard', 'colleague'],
    ids: { 'screen.root.**': 'block' },
    // The screen's own title is not kept, so it would be on the card and in no share.
    card: async (_ctx, input, tools) => {
      const { screen, emails } = input as { screen?: unknown; emails?: unknown };
      const mailed = mailedTo(emails);
      return {
        rows: [
          ...(mailed ? [{ labelKey: 'assistant:card.emails', value: mailed }] : []),
          ...(await tools.screen(screen)),
        ],
        used: ['screen.title', 'screen.root', ...(mailed ? ['emails'] : [])],
      };
    },
  },
  // Its answer is the screen another member shared, and the first opening of a day is noted for the
  // person: no `read`, as F-55 has it for `me.get`.
  sharedGet: {
    class: 'never',
    why: 'It notes that the user opened the link, so the user opens it themselves.',
  },
  // The user's own shares: titles, addresses with what became of the mail, never the notes. A title
  // is the user's words and can hold what a record says.
  sharedList: {
    class: 'read',
    about: 'Lists the screens the user shared: title, link or copy, addresses, state and end.',
    words: ['links', 'shared', 'sent', 'recipients'],
    grounds: 'overflow',
  },
  sharedRevoke: {
    class: 'always',
    about: 'Takes back a screen the user shared: its link opens for nobody any more.',
    repeat: 'safe',
    words: ['unshare', 'stop', 'link', 'withdraw'],
    ids: { id: 'share' },
  },
});
