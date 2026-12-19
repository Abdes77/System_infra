// The grant rows of `aiBuilder.propose` (design part 13, 2.30 and 5.3, beside part 4's
// builder-grants.test.ts): the procedure answers a member holding any of `config.edit.pages`,
// `config.edit.data` and `config.edit.workflows` (or `customize`, which implies them) and refuses
// every other grant set with FORBIDDEN; a scripted proposal touching a page, a field and a
// workflow keeps only the kinds the member's grants open, the others dropped as
// `kind_not_allowed`. The model is the scripted stand-in; nothing is written.
import { newId } from '@erp/db/id';
import type { GrantKey } from '@erp/permissions';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setMockFixtures } from '../../src/adapters/model.ts';
import { DEAL, ROLE_IDS } from '../procedures/support.ts';
import { GRANT_SETS, type GrantSet, type GrantWorkspace, grantWorkspace } from './support.ts';

const AI_ENV = [
  'ANTHROPIC_API_KEY',
  'AI_MODEL',
  'AI_FALLBACK_MODEL',
  'AI_TASK_OVERRIDES',
  'AI_BEDROCK_REGION',
  'AI_BEDROCK_MODEL',
  'AI_BEDROCK_ACCESS_KEY_ID',
  'AI_BEDROCK_SECRET_ACCESS_KEY',
  'AI_BEDROCK_FALLBACK_MODEL',
];
/** The grants that open the procedure, and the kinds of the proposal each keeps. */
const OPENS: Partial<Record<GrantSet, string[]>> = {
  'config.edit.pages': ['page'],
  'config.edit.data': ['field'],
  'config.edit.workflows': ['workflow'],
  customize: ['page', 'field', 'workflow'],
};

/** One proposal: a new page, a new field of the deals and a new workflow on them. */
function proposal(): unknown[] {
  const step = newId();
  return [
    {
      op: 'add',
      object: {
        id: 'new:page',
        kind: 'page',
        key: 'x_grants_page',
        body: {
          title: { en: 'Grants' },
          params: [],
          vars: [],
          root: { id: 'new:root', type: 'text', v: 1, settings: { text: { en: 'Grants' } } },
        },
      },
    },
    {
      op: 'add',
      object: {
        id: 'new:field',
        kind: 'field',
        key: 'x_grants_field',
        body: { typeId: DEAL, type: 'text', name: { en: 'Grants' }, order: 900 },
      },
    },
    {
      op: 'add',
      object: {
        id: 'new:workflow',
        kind: 'workflow',
        key: 'x_grants_workflow',
        body: {
          name: { en: 'Grants' },
          enabled: true,
          trigger: { kind: 'record', typeId: DEAL, on: ['created'] },
          runAs: { kind: 'trigger' },
          start: step,
          steps: [
            {
              id: step,
              type: 'notify',
              to: { roles: [ROLE_IDS.viewer] },
              title: { en: '{record} was created' },
            },
          ],
        },
      },
    },
  ];
}

let g: GrantWorkspace;

beforeAll(async () => {
  for (const name of AI_ENV) vi.stubEnv(name, '');
  g = await grantWorkspace({
    features: {
      'ai.builder': true,
      'builder.theme': true,
      'workflows.core': true,
      'views.core': true,
      'ai.route_eu': false,
    },
  });
  setMockFixtures([
    {
      match: 'grant rows',
      steps: [
        { toolCalls: [{ name: 'propose_ops', input: { ops: proposal(), summary: 'Three.' } }] },
      ],
    },
  ]);
}, 120_000);
afterAll(() => {
  setMockFixtures([]);
  vi.unstubAllEnvs();
});

describe('aiBuilder.propose against every grant set', () => {
  for (const set of GRANT_SETS) {
    const kinds = OPENS[set];
    it(`${kinds ? 'answers' : 'refuses'} ${set}${kinds ? ` and keeps only ${kinds.join(', ')}` : ''}`, async () => {
      await g.hold(set);
      const before = await g.draft();
      const res = await g.call(g.ws.mover, 'aiBuilder.propose', {
        description: 'grant rows: a page, a field and a workflow',
        focus: 'any',
        draftRev: before.rev,
      });
      if (!kinds) {
        expect(res.status, JSON.stringify(res.data)).toBe(403);
      } else {
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        const data = res.data as {
          ops: { object?: { kind: string } }[];
          issues: { code: string }[];
        };
        expect(data.ops.map((o) => o.object?.kind)).toEqual(kinds);
        const dropped = 3 - kinds.length;
        expect(data.issues.filter((i) => i.code === 'kind_not_allowed')).toHaveLength(dropped);
      }
      expect((await g.draft()).rev).toBe(before.rev);
    });
  }

  it('lists every grant set: the three edit keys and customize open it, no other key', () => {
    const opening = GRANT_SETS.filter((s) => OPENS[s] !== undefined);
    expect(opening.sort()).toEqual(
      (
        [
          'config.edit.data',
          'config.edit.pages',
          'config.edit.workflows',
          'customize',
        ] as GrantKey[]
      ).sort(),
    );
  });
});
