// The rows of `sites` (packages/api-contract/src/contract/sites.ts). The assistant may prepare and
// end what concerns a website, each time after asking. It never says yes for a person and never
// hands out a private link.
import { defineRules } from './registry.ts';

defineRules('sites', {
  list: {
    class: 'read',
    about: "Lists the workspace's websites with their status and web address.",
    words: ['homepage', 'web page', 'url', 'online'],
    grounds: 'none',
  },
  get: {
    class: 'read',
    about:
      'Shows one website: its status, web address, live and previous version, and whether staff still check it.',
    words: ['homepage', 'web page', 'online', 'stopped'],
    grounds: 'none',
  },
  versions: {
    class: 'read',
    about: 'Lists the saved versions of a website, the newest first, with who approved them.',
    words: ['homepage', 'history', 'draft', 'approved'],
    grounds: 'none',
  },
  create: {
    class: 'always',
    about: 'Creates an empty website with a free web address. It is not online yet.',
    words: ['homepage', 'web page', 'new', 'start'],
    repeat: 'once',
  },
  rename: {
    class: 'always',
    about: 'Gives a website another name; its web address stays.',
    words: ['homepage', 'edit', 'title'],
    repeat: 'safe',
    ids: { siteId: 'site' },
  },
  previewLink: {
    class: 'never',
    why: 'The link works by itself: who has it sees the version without signing in.',
  },
  endPreviewLinks: {
    class: 'always',
    about: 'Ends all private links to a version of a website: who has one sees nothing any more.',
    words: ['homepage', 'preview', 'share', 'revoke', 'stop link'],
    repeat: 'safe',
    ids: { siteId: 'site', versionId: 'siteVersion' },
  },
  approve: {
    class: 'never',
    why: 'It is a yes to what a person saw on the screen: only that person says it, there.',
  },
  withdraw: {
    class: 'always',
    about:
      'Takes back the approval of a version that is not online and ends all private links to it.',
    words: ['homepage', 'disapprove', 'undo', 'reject'],
    repeat: 'safe',
    ids: { siteId: 'site', versionId: 'siteVersion' },
  },
  feedback: {
    class: 'always',
    about: "Keeps the user's remark about a version of a website.",
    words: ['homepage', 'comment', 'opinion', 'change request'],
    repeat: 'once',
    ids: { siteId: 'site', versionId: 'siteVersion' },
  },
  pause: {
    class: 'always',
    about: 'Takes a website offline until it is resumed.',
    words: ['homepage', 'offline', 'hide', 'stop', 'close'],
    repeat: 'safe',
    ids: { siteId: 'site' },
  },
  resume: {
    class: 'always',
    about: 'Puts a paused website online again, with the version it had.',
    words: ['homepage', 'online', 'restart', 'unpause'],
    repeat: 'safe',
    ids: { siteId: 'site' },
  },
  // The revision it must name makes a second call a conflict.
  back: {
    class: 'always',
    about: 'Puts the version before the live one online again. Read the website first.',
    words: ['homepage', 'undo', 'restore', 'previous version'],
    repeat: 'safe',
    ids: { siteId: 'site' },
    card: async (_ctx, input) => ({
      rows: [
        {
          labelKey: 'assistant:card.siteRev',
          value: Number((input as { expectedRev: number }).expectedRev),
        },
      ],
      used: ['expectedRev'],
    }),
  },
  // A picture has no name (as in `knowledge.profile.update`): a document that shows one has no card.
  saveVersion: {
    class: 'always',
    about: 'Saves a complete website document as the next version. It does not go online by this.',
    words: ['homepage', 'edit', 'write', 'change', 'draft'],
    repeat: 'once',
    ids: { siteId: 'site', basedOn: 'siteVersion', 'doc.**': 'picture' },
  },
});
