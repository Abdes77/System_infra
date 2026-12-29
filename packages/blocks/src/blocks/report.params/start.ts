// The values the variables of an open page started with, for "Reset". The page has them when its
// first bar is drawn; a bar that is drawn again later (in a tab that was left and opened) finds them
// here instead of taking the values chosen meanwhile for the start.
import type { ScopeValue } from '@erp/records/expr';
import type { PageScope } from '../../hooks.ts';

type Vars = Readonly<Record<string, ScopeValue>>;

/**
 * By the function that sets the variables of one open page: it is new for each page that is opened,
 * and what is kept goes with it. The person is kept beside it, so nobody gets another's values.
 */
const starts = new WeakMap<PageScope['setVariable'], { userId: unknown; vars: Vars }>();

export function startValues({ scope, setVariable }: PageScope): Vars {
  const userId = scope.user.id;
  const known = starts.get(setVariable);
  if (known && known.userId === userId) return known.vars;
  const vars = scope.vars ?? {};
  starts.set(setVariable, { userId, vars });
  return vars;
}
