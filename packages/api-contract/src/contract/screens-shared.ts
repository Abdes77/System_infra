// `screens.shared*`: the screens a member shared (docs/design/part-46.md 4.6, track TAS5). Track
// TAS10 adds the rest of the group `screens` in a file of its own. A person sees and takes back
// their own shares only. An answer says of each address whether a mail went out, never why one did
// not: a reason would tell that the address is dead or that its owner complained.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const sharing = { feature: 'assistant.share', scope: 'tenant' } as const;

/** The most shares one `screens.sharedList` page holds, and the default. */
const SHARED_LIST_MAX = 50;
const SHARED_LIST_DEFAULT = 20;

/**
 * `open`: a link that works, of whose mails nothing is said (it had none, or their addresses were
 * removed after 30 days). `sending`: mails still go out. `sent`, `partly_sent`, `not_sent`: to
 * every address, to some, to none. `rights_changed`: the copy was not sent, because what the
 * sender may see changed since. `taken_back` and `expired` go before all of these.
 */
const sharedScreenStateSchema = z.enum([
  'open',
  'sending',
  'sent',
  'partly_sent',
  'not_sent',
  'rights_changed',
  'taken_back',
  'expired',
]);

/** `unconfirmed`: the mail provider never answered, and the mail is not sent again. */
const sharedRecipientStateSchema = z.enum(['waiting', 'sent', 'not_sent', 'unconfirmed']);

/** One share, as the person who made it sees it. */
const sharedScreenSchema = z.object({
  id: z.string(),
  kind: z.enum(['link', 'copy']),
  /** What the sender typed, else the catalog text "Shared screen" in the share's language. */
  title: z.string(),
  /** `/shared/<id>` on the workspace's address for a link; null for a copy. */
  path: z.string().nullable(),
  /** ISO times (UTC). */
  createdAt: z.string(),
  expiresAt: z.string(),
  revokedAt: z.string().nullable(),
  state: sharedScreenStateSchema,
  /** The addresses the sender gave; empty 30 days after sending. */
  recipients: z.array(z.object({ address: z.string(), state: sharedRecipientStateSchema })),
});

export const sharedScreens = {
  /**
   * The caller's own shares, ended ones too, newest first, with an opaque cursor; any other cursor
   * is `VALIDATION` `{ path: 'cursor', code: 'invalid_cursor' }`. `FORBIDDEN` to a support
   * session: the list holds addresses.
   */
  sharedList: procedure({ ...sharing, effect: 'read' })
    .input(
      z
        .object({
          cursor: z.string().max(500).optional(),
          limit: z.number().int().min(1).max(SHARED_LIST_MAX).default(SHARED_LIST_DEFAULT),
        })
        .optional(),
    )
    .output(z.object({ items: z.array(sharedScreenSchema), nextCursor: z.string().nullable() })),
  /**
   * Takes one of the caller's own shares back at once: nobody opens it any more, and a mail that
   * was not begun is not sent. `alreadySent` counts the mails that went out or are going out. A
   * second call answers the first time. Any id that is no share of the caller is `NOT_FOUND`;
   * `FORBIDDEN` to a support session and under an honoured preview header.
   */
  sharedRevoke: procedure({ ...sharing, effect: 'change' })
    .input(z.object({ id: z.string().max(100) }))
    .output(z.object({ id: z.string(), revokedAt: z.string(), alreadySent: z.number().int() })),
};
