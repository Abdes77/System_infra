// The builder's section "Workflows", as `sections.ts` knows it: the rest is loaded when the
// section is first opened.
import { Skeleton } from '@erp/ui';
import { lazy, Suspense } from 'react';

const Workflows = lazy(() => import('./Workflows.tsx').then((m) => ({ default: m.Workflows })));

export function WorkflowsSection() {
  return (
    <Suspense fallback={<Skeleton data-slot="workflows-loading" className="h-24 w-full" />}>
      <Workflows />
    </Suspense>
  );
}
