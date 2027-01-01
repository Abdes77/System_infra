// The builder's check in the browser (TUI04S02b, `packages/builder/src/workflow-editor/
// browser-check.ts`), which staff have in place of `workflows.check`, against the check the
// procedure makes (`workflowCheck`) for staff, on the bodies the builder's own test uses: the
// same problems, positions and order.
import { describe, expect, it } from 'vitest';
import { browserCheck } from '../../../builder/src/workflow-editor/browser-check.ts';
import {
  CHECKED_BODIES,
  FOUR,
  layerOf,
  ON_DEAL,
} from '../../../builder/test/workflow-editor/fixtures.ts';
import { workflowCheck } from '../../src/procedures/workflows.ts';

const draft = { layers: [layerOf(FOUR)], doc: { schemaVersion: 1, objects: [] } };

describe('the check in the browser and the check of the server', () => {
  it.each(CHECKED_BODIES)('%s: the same answer', (_name, body, problems) => {
    const { issues } = workflowCheck({ id: ON_DEAL, body, draft, holder: null, features: [] });
    expect(browserCheck(draft, body)).toEqual(issues);
    expect(issues.map((i) => [i.path, i.code])).toEqual(problems);
  });
});
