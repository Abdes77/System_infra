// The section before its parts have arrived. A file of its own: the lazy part must not have been
// loaded by an earlier test.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { WorkflowsSection } from '../../src/workflow-editor/Section.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the section Workflows while it loads', () => {
  it('shows a skeleton', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    // A synchronous act: the import of the rest cannot have answered when it returns.
    act(() => root.render(createElement(WorkflowsSection)));
    expect(host.querySelector('[data-slot="workflows-loading"]')).not.toBeNull();
    expect(host.querySelector('[data-slot="workflows"]')).toBeNull();
    act(() => root.unmount());
    host.remove();
  });
});
