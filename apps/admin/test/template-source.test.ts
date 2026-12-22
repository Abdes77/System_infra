// The template editor's source proposes (design part 13, 2.32): `propose` sends the template id
// and the request to `templates.aiPropose` and returns the proposal as it came; it applies nothing
// (no `templates.draftApply`, no publish) and leaves the source's revision where it was. The staff
// API is a fake standing in for `../src/api`.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { templateEditor } from '../src/routes/templates/source';

const fake = vi.hoisted(() => ({
  calls: [] as { name: string; input: unknown }[],
  answers: {} as Record<string, unknown>,
}));

vi.mock('../src/api', () => {
  const call =
    (name: string) =>
    async (input?: unknown): Promise<unknown> => {
      fake.calls.push({ name, input });
      return fake.answers[name];
    };
  return {
    api: {
      staff: { me: call('staff.me') },
      templates: {
        draftGet: call('templates.draftGet'),
        draftApply: call('templates.draftApply'),
        publish: call('templates.publish'),
        aiPropose: call('templates.aiPropose'),
      },
    },
  };
});

const TEMPLATE = '0190f200-0000-7000-8000-0000000013e5';
const PAGE = '0190f200-0000-7000-8000-0000000013e6';
const texts = {
  discardRefused: () => 'no discard',
  recordsRefused: () => 'no records',
  themeUploadRefused: () => 'no upload',
};
const DRAFT = {
  templateId: TEMPLATE,
  version: 2,
  baseVersion: 1,
  open: true,
  doc: { schemaVersion: 2, objects: [] },
  issues: [],
};
const PROPOSAL = {
  ops: [
    {
      op: 'add',
      object: {
        id: 'new:page',
        kind: 'page',
        key: 'ai_page',
        body: { title: { en: 'Page' }, params: [], vars: [] },
      },
    },
  ],
  summary: 'A page',
  issues: [{ path: 'ops.1', code: 'kind_not_allowed' }],
  doc: { schemaVersion: 2, objects: [] },
};

beforeEach(() => {
  fake.calls.length = 0;
  fake.answers = {
    'templates.draftGet': DRAFT,
    'templates.aiPropose': PROPOSAL,
  };
});

describe('the template source proposes', () => {
  it('sends the template id and the request to templates.aiPropose and returns the proposal', async () => {
    const { source } = templateEditor(TEMPLATE, texts);
    expect(source.propose).toBeTypeOf('function');
    const state = await source.load();
    const proposal = await source.propose?.(state, {
      description: 'A page that lists the deals',
      focus: 'page',
      pageId: PAGE,
    });
    expect(proposal).toEqual(PROPOSAL);
    expect(fake.calls.filter((c) => c.name === 'templates.aiPropose')).toEqual([
      {
        name: 'templates.aiPropose',
        input: {
          templateId: TEMPLATE,
          description: 'A page that lists the deals',
          focus: 'page',
          pageId: PAGE,
        },
      },
    ]);
  });

  it('applies nothing: no draftApply, no publish, and the revision is unchanged', async () => {
    const { source } = templateEditor(TEMPLATE, texts);
    const before = await source.load();
    await source.propose?.(before, { description: 'Fields for a ticket', focus: 'data' });
    const names = fake.calls.map((c) => c.name);
    expect(names).not.toContain('templates.draftApply');
    expect(names).not.toContain('templates.publish');
    // Without a page the call names none.
    expect(fake.calls.find((c) => c.name === 'templates.aiPropose')?.input).toEqual({
      templateId: TEMPLATE,
      description: 'Fields for a ticket',
      focus: 'data',
    });
    const after = await source.load();
    expect(after.rev).toBe(before.rev);
  });
});
