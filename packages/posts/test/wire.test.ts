// @vitest-environment node
// `otherIds` of an answer is optional: a wire written before it names none. `tsc -p tsconfig.test.json`
// reads this file, so each answer below is proof that its form is taken.
import { describe, expect, it } from 'vitest';
import type { LookAnswer, PublishAnswer } from '../src/wire.ts';

const published = { state: 'published', externalId: '1', url: null } as const;
const accepted = { state: 'accepted', externalId: null } as const;
const otherIds: readonly string[] = ['2'];

const answers: readonly (PublishAnswer | LookAnswer)[] = [
  published satisfies PublishAnswer,
  { ...published, otherIds } satisfies PublishAnswer,
  accepted satisfies PublishAnswer,
  { ...accepted, otherIds } satisfies PublishAnswer,
  published satisfies LookAnswer,
  { ...published, externalId: null, otherIds } satisfies LookAnswer,
];

describe('the further ids of a post', () => {
  it('may be named or left out', () => {
    expect(answers.map((a) => 'otherIds' in a)).toEqual([false, true, false, true, false, true]);
  });
});
