// The order of the answer: by channel, then place, then code, so that the same input gives the same list.
import { type IssuePlace, POST_ISSUE_CODES, type PostIssue } from '../doc.ts';

const PLACES = [
  'doc',
  'base',
  'text',
  'title',
  'link_title',
  'link',
  'media',
  'option',
  'ask',
  'claim',
] as const satisfies readonly IssuePlace['in'][];
const PLACE_RANK = new Map<string, number>(PLACES.map((name, i) => [name, i]));
const CODE_RANK = new Map<string, number>(POST_ISSUE_CODES.map((code, i) => [code, i]));

/** What tells two places of one kind apart: where it begins and ends, or its name. */
function detail(place: IssuePlace): { from: number; to: number; name: string } {
  if ('from' in place) return { from: place.from, to: place.to, name: '' };
  let name = '';
  if ('id' in place) name = place.id ?? '';
  else if ('key' in place) name = place.key;
  else if ('quote' in place) name = place.quote;
  else if ('path' in place) name = place.path;
  return { from: 0, to: 0, name };
}

/** By code unit, so that no language of the machine decides. */
function byText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** `issues` in order, each once. `channels`: the ids in the order of the document. */
export function inOrder(issues: readonly PostIssue[], channels: readonly string[]): PostIssue[] {
  const rank = new Map<string | null, number>([[null, -1]]);
  for (const id of channels) if (!rank.has(id)) rank.set(id, rank.size);
  const compare = (a: PostIssue, b: PostIssue): number => {
    const one = detail(a.place);
    const two = detail(b.place);
    return (
      (rank.get(a.channelId) ?? 0) - (rank.get(b.channelId) ?? 0) ||
      (PLACE_RANK.get(a.place.in) ?? 0) - (PLACE_RANK.get(b.place.in) ?? 0) ||
      one.from - two.from ||
      one.to - two.to ||
      byText(one.name, two.name) ||
      (CODE_RANK.get(a.code) ?? 0) - (CODE_RANK.get(b.code) ?? 0) ||
      byText(a.severity, b.severity) ||
      (a.over ?? 0) - (b.over ?? 0) ||
      byText(a.problem ?? '', b.problem ?? '')
    );
  };
  return [...issues]
    .sort(compare)
    .filter((issue, i, all) => i === 0 || compare(all[i - 1] as PostIssue, issue) !== 0);
}
