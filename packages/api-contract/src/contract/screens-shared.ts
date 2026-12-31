// `screens.share` and `screens.shared*`: sharing a screen, opening a shared one, and the screens a
// member shared (docs/design/part-46.md 4.6, track TAS5); the rest of the group `screens` is in
// `screens.ts`. Any member opens a link and gets what they may see of it themselves; a person lists
// and takes back their own shares only. An answer says of each address whether a mail went out,
// never why one did not: a reason would tell that the address is dead or that its owner complained.
//
// `sharedRevoke` needs no `assistant.share` and answers in a read-only or shut workspace: links go
// on opening in a read-only one, so they must be stoppable there. It names the feature `core`,
// because the features of lock-exempt procedures stay on in a read-only plan, and `assistant.share`
// must not.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { screenSchema } from '../schemas/screen.ts';

const sharing = { feature: 'assistant.share', scope: 'tenant' } as const;
const always = { ...sharing, feature: 'core', lockExempt: true } as const;

/** The most shares one `screens.sharedList` page holds, and the default. */
const SHARED_LIST_MAX = 50;
const SHARED_LIST_DEFAULT = 20;

/**
 * `open`: a link that works, of whose mails nothing is said (it had none, or their addresses were
 * removed after 30 days). `sending`: mails still go out. `sent`, `partly_sent`, `not_sent`: to
 * every address, to some, to none. `rights_changed`: stopped, because the sender's rights or
 * the set-up of the workspace changed; some mails may be out. `taken_back` and `expired` go before
 * all of these.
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
   * Keeps a screen as a link, or mails it as a link or as a copy (a PDF). It is judged as the
   * caller may see it now, from the published configuration, and nothing else is ever stored.
   * `path` is `/shared/<id>` for a link and null for a copy; `state` is `queued` while there is
   * mail to send. A repeat of the command answers the first share, once the input passed again; of
   * one that was taken back or has expired it is `commandId` `key_reused`.
   *
   * No `publicApi`: a share is one person's, and an API key has a role and no person. The input is
   * no strict object, as in `screens.check`: a strict one would send an unknown name back. What is
   * no screen is refused here with the neutral issues of `screenSchema`; every other refusal is
   * `VALIDATION` with a path and a code (`SCREENS_SHARE_REFUSALS` of the server). `NOT_FOUND`
   * without `assistant.screens`; `FORBIDDEN` to a support session.
   */
  share: procedure({ ...sharing, effect: 'change' })
    .input(
      z.object({
        screen: screenSchema,
        title: z.string().max(120).optional(),
        to: z.enum(['link', 'email']),
        kind: z.enum(['link', 'copy']),
        emails: z.array(z.string().max(254)).min(1).max(5).optional(),
        note: z.string().max(500).optional(),
        lang: z.string().max(100).optional(),
        timeZone: z.string().max(100).optional(),
        commandId: z.string().max(100),
      }),
    )
    .output(
      z.object({ id: z.string(), path: z.string().nullable(), state: z.enum(['ready', 'queued']) }),
    ),
  /**
   * Opens a link: any member of the workspace who is signed in and has it. `screen` is cut to what
   * the caller may see now and read through their own record store; for anybody but its owner it
   * holds no title, caption or text, and of the values in a filter only a date, a time, a yes or
   * no, an option of a field they see and a record they can read stay (permissions.md §5.8): a
   * part whose filter holds any other value is missing. `removed` counts the parts that are missing
   * for the caller, `screen` is null when none is left. `title` is what the sender typed when
   * sharing, else the catalog text in the language of the share; `owner.name` is `''` for a sender
   * without a name, never their address. `mine`: the caller is the owner.
   *
   * The first opening of a person and UTC day is noted, but the owner's. A support session opens
   * as the member it acts for, and a preview never opens more than the same request without it.
   *
   * One and the same `NOT_FOUND` for an unknown id, another tenant's, a copy, a link that expired
   * or was taken back, one whose owner is no member any more, and without `assistant.screens`. No
   * `publicApi`: a key has a role and no person.
   */
  sharedGet: procedure({ ...sharing, effect: 'read' })
    .input(z.object({ id: z.string().max(100) }))
    .output(
      z.object({
        title: z.string(),
        owner: z.object({ id: z.string(), name: z.string() }),
        mine: z.boolean(),
        screen: screenSchema.nullable(),
        removed: z.number().int().min(0),
        expiresAt: z.string(),
      }),
    ),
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
   * `FORBIDDEN` to a support session and under an honoured preview header. Lock-exempt, and there
   * without `assistant.share`.
   */
  sharedRevoke: procedure({ ...always, effect: 'change' })
    .input(z.object({ id: z.string().max(100) }))
    .output(z.object({ id: z.string(), revokedAt: z.string(), alreadySent: z.number().int() })),
};
