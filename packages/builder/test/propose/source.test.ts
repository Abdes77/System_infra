// `tenantSource(...).propose`: present only with `ai.builder` and `api.aiBuilder`; it proposes and
// applies nothing.
import { describe, expect, it, vi } from 'vitest';
import { type BuilderApi, type DraftState, tenantSource } from '../../src/index.tsx';

const state = {
  open: true,
  baseVersion: 1,
  rev: 7,
  doc: { schemaVersion: 1, objects: [] },
  layers: [],
  issues: [],
  grants: {},
} as unknown as DraftState;

const proposal = {
  ops: [],
  summary: 'Nothing to change',
  issues: [{ path: 'x', code: 'c' }],
  doc: { schemaVersion: 1, objects: [] },
};

function make(propose = vi.fn(async (_input: unknown) => proposal)) {
  const builder = { draftGet: vi.fn(), draftApply: vi.fn() };
  const api = { builder, aiBuilder: { propose } } as unknown as BuilderApi;
  return { api, builder, propose };
}

describe('tenantSource propose', () => {
  it('is absent without ai.builder in the features, or without api.aiBuilder', () => {
    const { api } = make();
    expect(tenantSource(api).propose).toBeUndefined();
    expect(tenantSource(api, { features: ['builder'] }).propose).toBeUndefined();
    const bare = { builder: {} } as unknown as BuilderApi;
    expect(tenantSource(bare, { features: ['ai.builder'] }).propose).toBeUndefined();
  });

  it('sends the request with the state rev, returns the proposal and applies nothing', async () => {
    const { api, builder, propose } = make();
    const source = tenantSource(api, { features: ['builder', 'ai.builder'] });
    const out = await source.propose?.(state, {
      description: 'a page',
      focus: 'page',
      pageId: 'p1',
    });
    expect(propose).toHaveBeenCalledWith({
      description: 'a page',
      focus: 'page',
      pageId: 'p1',
      draftRev: 7,
    });
    expect(out).toEqual(proposal);
    expect(builder.draftApply).not.toHaveBeenCalled();
  });

  it('leaves pageId out when none is given', async () => {
    const { api, propose } = make();
    await tenantSource(api, { features: ['ai.builder'] }).propose?.(state, {
      description: 'fields',
      focus: 'data',
    });
    expect(propose).toHaveBeenCalledWith({ description: 'fields', focus: 'data', draftRev: 7 });
  });

  it('lets an error of the procedure reach the caller unchanged', async () => {
    const error = Object.assign(new Error('draft_rev'), { code: 'CONFLICT' });
    const { api, builder } = make(
      vi.fn(async () => {
        throw error;
      }),
    );
    const source = tenantSource(api, { features: ['ai.builder'] });
    await expect(source.propose?.(state, { description: 'x', focus: 'any' })).rejects.toBe(error);
    expect(builder.draftApply).not.toHaveBeenCalled();
  });
});
