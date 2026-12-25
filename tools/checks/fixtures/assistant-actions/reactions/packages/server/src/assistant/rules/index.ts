// A good row for every procedure of the fake contract: this case is about reactions only.
import { contract } from '../../../../api-contract/src/index.ts';

const rules = new Map<string, object>();
const add = (node: object, path: string[]) => {
  if ('~orpc' in node) rules.set(path.join('.'), { class: 'never', why: 'Not in this case.' });
  else for (const [key, below] of Object.entries(node)) add(below, [...path, key]);
};
add(contract, []);

export const allRules = () => rules;
