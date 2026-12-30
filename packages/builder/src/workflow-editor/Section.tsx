// The builder's section "Workflows", as `sections.ts` knows it: the rest is loaded when the
// section is first opened.
import { Skeleton } from '@erp/ui';
import { Suspense } from 'react';
import { lazySection } from '../lazy-section.tsx';

const Workflows = lazySection(() => import('./Workflows.tsx').then((m) => m.Workflows));

export function WorkflowsSection() {
  return (
    <Suspense fallback={<Skeleton data-slot="workflows-loading" className="h-24 w-full" />}>
      <Workflows />
    </Suspense>
  );
}
