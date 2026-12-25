// The body with the step as it is typed: the formulas of a form read their names from it, and
// what the format says about the copy is read from it.
import type { WorkflowBody } from '@erp/workflow';
import { createContext, createElement, type ReactNode, useContext } from 'react';
import { FormulaBodyProvider } from '../inputs/FormulaInput.tsx';

const FormBody = createContext<WorkflowBody | null>(null);
export const useFormBody = () => useContext(FormBody);

export function FormBodyProvider({ body, children }: { body: WorkflowBody; children: ReactNode }) {
  return createElement(
    FormBody.Provider,
    { value: body },
    createElement(FormulaBodyProvider, { value: body }, children),
  );
}
