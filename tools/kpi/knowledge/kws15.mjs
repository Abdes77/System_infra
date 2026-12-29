// KWS15, what leaves: the requests to the model, caught whole by the stand-in. The cases are
// packages/server/test/knowledge/kws15.test.ts; the value is the number that failed.
import { measureSuite } from '../knowledge.mjs';

export const id = 'KWS15';
export const target =
  '0 characters of the knowledge base at off, 0 internal facts at public, over >= 21 cases';
export const SUITE = 'packages/server/test/knowledge/kws15.test.ts';
export const MIN_CASES = 21;

export const measure = async () => measureSuite([SUITE], { minCases: MIN_CASES });
