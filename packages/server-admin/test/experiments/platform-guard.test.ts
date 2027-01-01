// The stories of the guard told to the platform, group by group as its steps connect them.
import { afterAll, vi } from 'vitest';
import { tellGuardStories } from './guard/tell.ts';
import { PlatformGuardHome } from './platform-guard-home.ts';

vi.mock('@erp/db', async (importOriginal) => {
  const { faultyDb } = await import('../../../server/test/experiments/faulty-db.ts');
  return faultyDb(await importOriginal<typeof import('@erp/db')>());
});

const home = new PlatformGuardHome();
afterAll(() => home.close());

tellGuardStories(home, 'platform', ['list', 'start', 'arm', 'touch', 'apply', 'watch']);
