// Adds a real domain to the hosting project, reads the DNS record it asks for, and removes it
// again. Run with `pnpm test:live hosting`; skipped without HOSTING_API_TOKEN, HOSTING_PROJECT_ID
// and HOSTING_LIVE_DOMAIN (a name under a domain you control; it is added and removed again).
import { describe, expect, it } from 'vitest';
import { addDomain, checkDomain, removeDomain } from '../../src/adapters/hosting.ts';

const domain = process.env.HOSTING_LIVE_DOMAIN;
const ready = Boolean(process.env.HOSTING_API_TOKEN && process.env.HOSTING_PROJECT_ID && domain);

describe.skipIf(!ready)('live hosting domains', () => {
  it('adds a domain, names the record to create, and removes it', async () => {
    const name = (domain as string).toLowerCase();
    try {
      const added = await addDomain(name);
      expect(['CNAME', 'A', 'TXT']).toContain(added.record.type);
      expect(added.record.value.length).toBeGreaterThan(0);
      const checked = await checkDomain(name);
      // Without the record in DNS the domain does not verify.
      expect(checked.verified).toBe(false);
    } finally {
      await removeDomain(name);
    }
  }, 60_000);
});
