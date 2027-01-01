// The body with the step as it is typed: what the format says about the copy is read from it. The
// names a formula may use are not: they come from the trigger and the steps above, so the saved
// body has them too, also while the copy is something the format refuses (`scopeAt` then says none).
import type { WorkflowBody } from '@erp/workflow';
import { createContext, useContext } from 'react';

const FormBody = createContext<WorkflowBody | null>(null);
export const useFormBody = () => useContext(FormBody);
export const FormBodyProvider = FormBody.Provider;
