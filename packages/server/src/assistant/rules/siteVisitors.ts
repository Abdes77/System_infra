// The rows of `siteVisitors` (packages/api-contract/src/contract/site-visitors.ts).
import { defineRules } from './registry.ts';

defineRules('siteVisitors', {
  figures: {
    class: 'read',
    about:
      'Shows how a website was used in a span of days: visits, page views, where visitors came from, forms.',
    words: ['homepage', 'traffic', 'statistics', 'analytics', 'visitors', 'page views'],
    grounds: 'none',
  },
  // It deletes, and nothing brings the visits back.
  forget: {
    class: 'always',
    about:
      'Deletes the website visits that led to one record, when that person asks for it. They cannot be brought back.',
    words: ['homepage', 'privacy', 'gdpr', 'erase', 'delete', 'visitor'],
    repeat: 'safe',
    ids: { typeId: 'type', recordId: 'record' },
  },
});
