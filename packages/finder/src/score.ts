// Score and order of prospects (TLFKS10; design part 39, 4.4 and 9.3).
import { hash53 } from './internal/hash.ts';
import type { Answers, FinderPlan } from './types.ts';

/**
 * A number from 0 to 1000 and a yes or no from quoted answers. `because`: per question
 * `right:<key>`, `wrong:<key>` or `unknown:<key>`, then `must:<key>` and `below_line`.
 */
export function scoreOf(
  plan: FinderPlan,
  answers: Answers,
): { score: number; fit: boolean; because: string[] } {
  const because: string[] = [];
  const failedMust: string[] = [];
  let all = 0;
  let right = 0;
  for (const { key, wants, weight, must } of plan.questions) {
    // Own members only: a question may have the key `constructor`.
    const answer = Object.hasOwn(answers, key) ? answers[key] : undefined;
    const verdict =
      answer === wants ? 'right' : answer === 'yes' || answer === 'no' ? 'wrong' : 'unknown';
    because.push(`${verdict}:${key}`);
    all += weight;
    if (verdict === 'right') right += weight;
    else if (must) failedMust.push(`must:${key}`);
  }
  const score = all === 0 ? 1000 : Math.floor((1000 * right) / all);
  const enough = score >= plan.line;
  because.push(...failedMust);
  if (!enough) because.push('below_line');
  return { score, fit: enough && failedMust.length === 0, because };
}

/** The place among equal scores, the same in every run: smaller comes first. */
export function orderOf(planId: string, key: string): number {
  return hash53(`${planId}\u001f${key}`);
}
