// The rows of `builder` (packages/api-contract/src/contract/builder.ts). Every change of the
// configuration concerns everybody, so each is asked.
import { defineRules } from './registry.ts';

defineRules('builder', {
  versions: {
    class: 'read',
    about:
      "Lists the published versions of the workspace's setup, newest first, with who published and the note.",
    words: ['configuration', 'history', 'published', 'releases'],
    grounds: 'none',
  },
  draftApply: {
    class: 'always',
    about:
      'Changes the unpublished draft of the setup: types, fields, pages, roles or workflows. Nobody sees it before publishing.',
    words: ['configuration', 'customize', 'field', 'page', 'add'],
    repeat: 'safe',
    ids: { 'ops.**': 'draft' },
  },
  draftDiscard: {
    class: 'always',
    about:
      'Throws away all unpublished changes of the draft. Use it only when the user asks for it.',
    words: ['configuration', 'reset', 'undo'],
    repeat: 'safe',
  },
  publish: {
    class: 'always',
    about: 'Publishes the draft, so that everybody in the workspace gets the new setup.',
    words: ['configuration', 'release', 'go live', 'apply'],
    repeat: 'safe',
  },
  rollback: {
    class: 'always',
    about: 'Makes an earlier published version the current setup again, for everybody.',
    words: ['configuration', 'restore', 'revert', 'undo'],
    repeat: 'once',
  },
  draftGet: {
    class: 'never',
    why: 'It hands over the whole draft and its layers in one call.',
    page: '/builder',
  },
  themeUpload: {
    class: 'never',
    why: 'It takes the bytes of a file.',
    page: '/builder',
  },
});
