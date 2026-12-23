// One playbook generation with the real model and its web search (TKNW2S05b; docs/HUMAN_TODO.md
// 9.TKNW2-1): a row is opened, one pass of the staff worker's runner researches and writes it, and
// it ends a draft. Run with `pnpm test:live playbooks`; skipped without ERP_LIVE=1,
// ANTHROPIC_API_KEY and AI_MODEL. It takes some minutes and deletes its row afterwards.
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { completenessIssues, parsePlaybookDocument } from '@erp/knowledge/playbooks';
import { describe, expect, it } from 'vitest';
import { PLAYBOOK_CALL_TIMEOUT_MS, runPlaybookTick } from '../../src/playbooks/runner.ts';
import { getPlaybookVersion, openGeneration } from '../../src/playbooks/store.ts';

const ready = Boolean(
  process.env.ERP_LIVE === '1' && process.env.ANTHROPIC_API_KEY && process.env.AI_MODEL,
);

describe.skipIf(!ready)('live playbook research', () => {
  it(
    'researches and writes the playbook of one trade',
    async () => {
      const segment = `live-${newId().replaceAll('-', '').slice(-12)}`;
      const { version } = await openGeneration({
        segment,
        brief: {
          segment: { slug: segment, name: 'Roofing', description: null },
          regions: ['Colorado, United States'],
          today: new Date().toISOString().slice(0, 10),
        },
        staffId: null,
      });
      try {
        expect(await runPlaybookTick()).toMatchObject({ kind: 'draft' });
        const row = await getPlaybookVersion(segment, version);
        expect(row).toMatchObject({ status: 'draft', attempts: 1, errorCode: null });
        expect(row?.tokens).toBeGreaterThan(0);
        expect(row?.sources.length).toBeGreaterThan(0);
        const parsed = parsePlaybookDocument(row?.document);
        expect(parsed.ok).toBe(true);
        if (parsed.ok) expect(completenessIssues(parsed.document)).toEqual([]);
      } finally {
        await authDb('admin').query('delete from platform.knowledge_playbooks where segment = $1', [
          segment,
        ]);
      }
    },
    PLAYBOOK_CALL_TIMEOUT_MS + 60_000,
  );
});
