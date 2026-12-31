// The rows of `knowledge` (packages/api-contract/src/contract/knowledge.ts). Facts and website
// sources are not records; what the AI tells customers comes from them, so each change is asked.
// What of them may go to a model is the workspace's setting `ai.sends`: the handlers apply it to
// every answer the assistant gets (`toModel` in ../../procedures/knowledge.ts).
import { defineRules } from './registry.ts';

defineRules('knowledge', {
  'sources.list': {
    class: 'read',
    about: "Lists the website the AI's knowledge is read from, with its status and last reading.",
    words: ['website', 'crawl', 'knowledge base'],
    grounds: 'none',
  },
  'sources.add': {
    class: 'always',
    about:
      'Adds the website of the workspace and reads facts from it. It costs money and is limited per day. Set own only when the user says the site is theirs.',
    words: ['website', 'crawl', 'import'],
    repeat: 'safe',
  },
  'sources.remove': {
    class: 'always',
    about: 'Removes the website source and archives its facts that nobody edited.',
    words: ['website', 'delete'],
    repeat: 'safe',
    ids: { id: 'source' },
  },
  'sources.crawl': {
    class: 'always',
    about: 'Reads the website again to refresh the facts. It costs money and is limited per day.',
    words: ['website', 'refresh', 'update'],
    repeat: 'once',
    ids: { id: 'source' },
  },
  'items.list': {
    class: 'read',
    about:
      'Lists the facts of the knowledge base, by category if asked. Use it to show or find a fact.',
    words: ['knowledge base', 'faq', 'answers'],
    grounds: 'none',
  },
  'items.create': {
    class: 'always',
    about:
      'Adds a fact to the knowledge base: one the AI may tell customers, or with audience internal only for members.',
    words: ['knowledge base', 'faq', 'new', 'write'],
    repeat: 'once',
  },
  'items.update': {
    class: 'always',
    about:
      'Changes the text, title, category or audience of a fact; reading the website no longer changes it.',
    words: ['knowledge base', 'faq', 'edit', 'correct'],
    repeat: 'safe',
    ids: { id: 'fact' },
  },
  'items.archive': {
    class: 'always',
    about: 'Archives a fact so the AI no longer uses it, or restores an archived one.',
    words: ['knowledge base', 'delete', 'hide', 'restore'],
    repeat: 'safe',
    ids: { id: 'fact' },
  },
  'items.pin': {
    class: 'always',
    about: 'Pins a fact so that the AI always gets it, or unpins it.',
    words: ['knowledge base', 'important', 'always'],
    repeat: 'safe',
    ids: { id: 'fact' },
  },
  'profile.get': {
    class: 'read',
    about:
      "Shows the business profile: names, numbers, address, opening hours, phone, and each value's source.",
    words: ['firm', 'business', 'opening hours', 'address', 'phone number'],
    grounds: 'none',
  },
  // A stale version is refused, so a second call changes nothing.
  'profile.update': {
    class: 'always',
    about:
      'Changes fields of the business profile, which the AI tells customers. Read the profile first.',
    words: ['firm', 'business', 'opening hours', 'address', 'phone number', 'edit'],
    repeat: 'safe',
    ids: { 'fields.logoId': 'picture' },
  },
  'publicPages.list': {
    class: 'read',
    about:
      'Lists public pages about the business on other websites: those read for facts and those waiting to be confirmed.',
    words: ['directory', 'public page', 'website', 'knowledge base'],
    grounds: 'none',
  },
  'publicPages.add': {
    class: 'always',
    about:
      'Lists the address of a public page about the business. Nothing is read before it is confirmed. Only an address the user gave.',
    words: ['directory', 'public page', 'website'],
    repeat: 'safe',
  },
  'publicPages.confirm': {
    class: 'always',
    about:
      'Confirms that a public page is about this business and reads facts from it. It costs money and is limited per day. Only when the user says so.',
    words: ['directory', 'public page', 'confirm'],
    repeat: 'safe',
    ids: { id: 'publicPage' },
  },
  'publicPages.remove': {
    class: 'always',
    about:
      'Takes a public page that is not about this business off the list for good and archives its facts that nobody edited.',
    words: ['directory', 'public page', 'delete'],
    repeat: 'safe',
    ids: { id: 'publicPage' },
  },
  'questions.list': {
    class: 'read',
    about:
      'Lists the open questions about the business, at most five, with the values its pages give when they differ.',
    words: ['question', 'missing', 'business', 'profile'],
    grounds: 'none',
  },
  // A stale version is refused, so a second call changes nothing.
  'questions.answer': {
    class: 'always',
    about:
      'Answers an open question about the business with what the user said; the AI tells customers. Null only when the user says it does not apply.',
    words: ['question', 'answer', 'business', 'profile'],
    repeat: 'safe',
    ids: { id: 'question' },
  },
  // Its links work by themselves, and a picture has no name a card could tell.
  'images.list': {
    class: 'never',
    why: 'The answer holds links to the pictures that work by themselves.',
  },
  'images.hide': {
    class: 'never',
    why: 'A picture has no name to ask about: the user picks it where it can be seen.',
  },
  'images.remove': {
    class: 'never',
    why: 'Removes a picture for good, and it has no name to ask about: the user picks it by eye.',
  },
  'playbook.get': {
    class: 'read',
    about: "Shows the playbook of the workspace's trade: jobs, questions, objections and prices.",
    words: ['trade', 'industry', 'qualification', 'objections'],
    grounds: 'none',
  },
  // No version is checked: a second call would undo what a colleague wrote after the first.
  'playbook.override': {
    class: 'always',
    about:
      "Replaces one section of the trade's playbook with the workspace's own. Read the playbook first.",
    words: ['trade', 'edit', 'qualification', 'objections'],
    repeat: 'once',
  },
  'playbook.reset': {
    class: 'always',
    about: "Drops the workspace's own text of one playbook section for the published one.",
    words: ['trade', 'undo', 'original'],
    repeat: 'once',
  },
  search: {
    class: 'read',
    about: 'Finds the facts the AI would use for a customer message or question.',
    words: ['knowledge base', 'faq', 'answer', 'look up'],
    grounds: 'none',
  },
});
