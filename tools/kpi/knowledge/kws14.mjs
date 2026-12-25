// KWS14, who gets what: every registered reader of the knowledge base, facts of both audiences,
// two tenants, every setting of `ai.sends`. The cases are
// packages/server/test/knowledge/kws14.test.ts; the value is the number that failed.
import { measureSuite } from '../knowledge.mjs';

export const id = 'KWS14';
export const target = '0 facts a reader may not have, over >= 40 cases';
export const SUITE = 'packages/server/test/knowledge/kws14.test.ts';
export const MIN_CASES = 40;

export const measure = async () => measureSuite([SUITE], { minCases: MIN_CASES });
