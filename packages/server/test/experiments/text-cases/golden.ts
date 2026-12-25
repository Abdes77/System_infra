// The platform's billing mails and the texts of the catalog block `billingMail`, as `main` made them
// on 25 December 2026, before a wording could be laid over the catalog. Kept for good: whoever
// changes a word or the frame of these mails on purpose writes the file again and says so.
//
// golden-mails.json was written once from the root of the repository, never by a test:
//   TSX_TSCONFIG_PATH=packages/server/tsconfig.json pnpm exec tsx -e "
//     import('./packages/server/test/experiments/text-cases/golden.ts').then(async (g) =>
//       (await import('node:fs')).writeFileSync(g.GOLDEN_FILE, await g.goldenFile()))"
//
// Nothing is left out: the mails hold no time of making, no id and no random value, so two runs
// give the same bytes. `to` is not stored, because the caller gives it and no text depends on it.
import { fileURLToPath } from 'node:url';
import { billingNoticeMessage, emailText } from '../../../src/emails/index.ts';
import en from '../../../src/emails/locales/en.json' with { type: 'json' };

export const GOLDEN_FILE = fileURLToPath(new URL('./golden-mails.json', import.meta.url));

const KINDS = ['payment_failed', 'trial_ending', 'restricted', 'shut', 'closed'] as const;

const link = 'https://acme.example.test/settings/billing';
const date = new Date('2026-12-30T10:30:00.000Z');
const WAYS = {
  'link and date': { workspace: 'Acme', link, date },
  'no link': { workspace: 'Acme', link: null, date },
  'no date': { workspace: 'Acme', link, date: null },
  'odd name': { workspace: 'A&B <b>{{date}}</b> شركة النور', link, date },
};

export interface GoldenMail {
  subject: string;
  html: string;
  text: string;
}

/** Each kind of billing mail in each way it is sent, by `<kind>, <way>`. */
export async function goldenMails(): Promise<Record<string, GoldenMail>> {
  const mails: Record<string, GoldenMail> = {};
  for (const kind of KINDS) {
    for (const [way, props] of Object.entries(WAYS)) {
      const { subject, html, text } = await billingNoticeMessage('payer@example.test', {
        kind,
        ...props,
      });
      mails[`${kind}, ${way}`] = { subject, html, text: text ?? '' };
    }
  }
  return mails;
}

type Node = string | { [key: string]: Node };

const keysOf = (node: Node, path: string): string[] =>
  typeof node === 'string'
    ? [path]
    : Object.entries(node).flatMap(([name, child]) => keysOf(child, `${path}.${name}`));

/** Every text of `billingMail`: by its key as it is, and by `<key>, filled` with `[name]` for each mark. */
export function goldenTexts(): Record<string, string> {
  const texts: Record<string, string> = {};
  for (const key of keysOf(en.billingMail, 'billingMail')) {
    const text = emailText(key);
    const names = [...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1] ?? '');
    texts[key] = text;
    texts[`${key}, filled`] = emailText(
      key,
      'en',
      Object.fromEntries(names.map((name) => [name, `[${name}]`])),
    );
  }
  return texts;
}

/** What golden-mails.json holds, to the byte. */
export const goldenFile = async (): Promise<string> =>
  `${JSON.stringify({ mails: await goldenMails(), texts: goldenTexts() }, null, 2)}\n`;
