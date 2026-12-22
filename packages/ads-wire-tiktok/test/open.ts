/**
 * The members of `wire` that are still stand-ins. The step that builds one removes it here;
 * `members.test.ts` compares this list with the object.
 */
export const OPEN: string[] = [
  'readFigures',
  'setStatus',
  'setBudget',
  'setEndDay',
  'setBid',
  'listLeadForms',
  'listLeads',
  'listConversions',
  'createConversion',
  'sendResults',
  'manager.createAccount',
  'manager.findAccounts',
  'manager.readBalance',
  'manager.moveBalance',
  'leadHook',
];
