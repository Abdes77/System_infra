// Adapted from the robots.txt cases of packages/knowledge/src/crawl/crawl.test.ts of the owner's
// repository (THIRD_PARTY.md), against the wrapper of `robots-parser`.
import { describe, expect, it } from 'vitest';

import {
  ALLOW_ALL,
  DISALLOW_ALL,
  ROBOTS_AGENT,
  robotsForStatus,
  robotsRules,
} from '../src/index.ts';

describe('robots.txt', () => {
  const rules = robotsRules(
    [
      '# comment',
      'User-agent: *',
      'Disallow: /private/',
      'Disallow: /*.pdf$',
      'Allow: /private/press/',
      'Disallow: /search',
      '',
      'User-agent: BadBot',
      'Disallow: /',
      '',
      'Sitemap: https://x.example.com/sitemap.xml',
    ].join('\r\n'),
  );

  it('applies the longest matching rule of the group for everyone', () => {
    expect(rules.available).toBe(true);
    expect(rules.allows('/')).toBe(true);
    expect(rules.allows('/services')).toBe(true);
    expect(rules.allows('/private/notes')).toBe(false);
    expect(rules.allows('/private/press/2026')).toBe(true);
    expect(rules.allows('/files/brochure.pdf')).toBe(false);
    expect(rules.allows('/files/brochure.pdf?download=1')).toBe(true);
    expect(rules.allows('/search?q=roof')).toBe(false);
  });

  it('lets Allow win a tie in length', () => {
    const tie = robotsRules('User-agent: *\nDisallow: /p/\nAllow: /p/\n');
    expect(tie.allows('/p/x')).toBe(true);
  });

  it('prefers the group that names VanyreBot, and treats an empty Disallow as none', () => {
    expect(ROBOTS_AGENT).toBe('VanyreBot');
    const named = robotsRules(
      'User-agent: *\nDisallow: /\n\nUser-agent: VanyreBot\nDisallow:\nDisallow: /admin\n',
    );
    expect(named.allows('/services')).toBe(true);
    expect(named.allows('/admin/x')).toBe(false);
    // The agent name is matched without regard to case.
    const lower = robotsRules('User-agent: *\nDisallow: /\n\nUser-agent: vanyrebot\nAllow: /\n');
    expect(lower.allows('/services')).toBe(true);
    // Another bot's group does not apply to us; without a group of ours `*` does.
    const other = robotsRules('User-agent: OtherBot\nDisallow: /\n\nUser-agent: *\nDisallow: /x\n');
    expect(other.allows('/services')).toBe(true);
    expect(other.allows('/x')).toBe(false);
  });

  it('treats an empty file and a closed site', () => {
    expect(robotsRules('User-agent: *\nDisallow: /\n').allows('/')).toBe(false);
    expect(robotsRules('').allows('/anything')).toBe(true);
    expect(ALLOW_ALL.allows('/x')).toBe(true);
    expect(DISALLOW_ALL.allows('/x')).toBe(false);
    expect(DISALLOW_ALL.available).toBe(false);
    expect(ALLOW_ALL.available).toBe(true);
  });

  it('takes a path the way the crawler has it, whatever it starts with', () => {
    expect(rules.allows('private/notes')).toBe(false);
    expect(rules.allows('//private/notes')).toBe(true);
  });

  it('reads 2xx, allows on 4xx and closes on anything else (RFC 9309)', () => {
    const body = 'User-agent: *\nDisallow: /private/\n';
    expect(robotsForStatus(200, body).allows('/private/x')).toBe(false);
    expect(robotsForStatus(204, body).available).toBe(true);
    expect(robotsForStatus(404, body)).toBe(ALLOW_ALL);
    expect(robotsForStatus(403, body)).toBe(ALLOW_ALL);
    expect(robotsForStatus(500, body)).toBe(DISALLOW_ALL);
    expect(robotsForStatus(503, body)).toBe(DISALLOW_ALL);
    expect(robotsForStatus(301, body)).toBe(DISALLOW_ALL);
    expect(robotsForStatus(0, body)).toBe(DISALLOW_ALL);
  });
});
