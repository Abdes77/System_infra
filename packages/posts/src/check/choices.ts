// The answers to what a network asks of a person for each post, and the wishes and titles beside them.
import type { AccountFacts } from '../doc.ts';
import type { PostChoice } from '../rules.ts';
import { isDay } from '../time.ts';
import { type ChannelCase, isBlank } from './case.ts';
import { isHttps } from './hosts.ts';

type Options = Readonly<Record<string, string>>;

const answerOf = (options: Options, key: string): string | null =>
  Object.hasOwn(options, key) ? (options[key] as string) : null;

/** Whether the choice is asked for with these answers. */
function isAsked({ when, unless }: PostChoice, options: Options): boolean {
  const holds = ({ key, is }: NonNullable<PostChoice['when']>) => {
    const answer = answerOf(options, key);
    return answer !== null && is.includes(answer);
  };
  return (when === null || holds(when)) && (unless === undefined || !holds(unless));
}

function fits(choice: PostChoice, answer: string, account: AccountFacts): boolean {
  const { key, type, of } = choice;
  if (Object.hasOwn(account.options, key) && !account.options[key]?.includes(answer)) return false;
  if (type === 'one') return of.includes(answer);
  if (type === 'date') return isDay(answer);
  if (type === 'address') return isHttps(answer);
  return true;
}

/** A link that this answer has no place for would be lost, and so would a button without its link. */
function checkLinkOf({ link: rule }: PostChoice, answer: string, { channel, say }: ChannelCase) {
  if (rule === undefined) return;
  const { link } = channel;
  if (link !== null && rule.bars.includes(answer)) say('link_not_allowed', { in: 'link' });
  if (link === null && rule.needs.includes(answer)) say('link_missing', { in: 'link' });
}

export function checkChoices(c: ChannelCase): void {
  const { channel, known, say } = c;
  const { options } = channel;
  const { choices } = known.rules;
  const asked = choices.filter((choice) => isAsked(choice, options));
  for (const key of Object.keys(options)) {
    if (!asked.some((choice) => choice.key === key)) say('not_supported', { in: 'option', key });
  }
  for (const choice of asked) {
    const { key, required, type, max } = choice;
    const answer = answerOf(options, key);
    if (answer === null) {
      if (required) say('choice_missing', { in: 'option', key });
      continue;
    }
    // Also one that need not be given: an answer that is there goes out, and a blank one is none.
    if (isBlank(answer)) {
      say('choice_missing', { in: 'option', key });
      continue;
    }
    checkLinkOf(choice, answer, c);
    const over = type === 'text' && max !== null ? answer.length - max : 0;
    if (over > 0) say('choice_missing', { in: 'option', key }, { over });
    else if (!fits(choice, answer, known.account)) say('choice_missing', { in: 'option', key });
  }
  // Days are written so that their order is that of their text.
  const day = (key: string): string | null => {
    const answer = asked.some((one) => one.key === key && one.type === 'date')
      ? answerOf(options, key)
      : null;
    return answer !== null && isDay(answer) ? answer : null;
  };
  const from = day('from');
  const to = day('to');
  if (from !== null && to !== null && to < from) say('choice_missing', { in: 'option', key: 'to' });
}
