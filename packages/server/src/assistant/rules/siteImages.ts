// The rows of `siteImages` (packages/api-contract/src/contract/sites.ts).
import { defineRules } from './registry.ts';

defineRules('siteImages', {
  // The same picture again answers the id it has.
  add: {
    class: 'always',
    about: 'Adds a picture the user uploaded to a website, so that its pages can show it.',
    words: ['homepage', 'photo', 'image', 'logo'],
    repeat: 'safe',
    ids: { siteId: 'site', fileId: 'file' },
  },
});
