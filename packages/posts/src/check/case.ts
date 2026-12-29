// What the parts of the check share: one channel of the document with everything known about it, and how
// an issue is written down.
import type { CheckChannel, IssuePlace, MediaFacts, PostChannel, PostIssue } from '../doc.ts';
import type { LinkWay, PostForm } from '../rules.ts';
import { normalText } from '../text.ts';
import type { Words } from './words.ts';

export type Say = (
  code: PostIssue['code'],
  place: IssuePlace,
  more?: Partial<Pick<PostIssue, 'severity' | 'over' | 'problem'>>,
) => void;

/** A piece of public words, and where it stands. */
export interface Piece extends Words {
  /** The place of a part of it. */
  at(from: number, to: number): IssuePlace;
}

export interface ChannelCase {
  id: string;
  channel: PostChannel;
  known: CheckChannel;
  /** The files that are known, in the order shown. */
  media: readonly MediaFacts[];
  /** null: a file is unknown, or no network takes such a mix. */
  form: PostForm | null;
  /** Where a link goes; null where the form would decide and is not known. */
  way: LinkWay | null;
  pieces: readonly Piece[];
  say: Say;
}

/** Writes into `issues` for one channel, or with null for the whole post. */
export function sayInto(issues: PostIssue[], channelId: string | null): Say {
  return (code, place, more) => {
    issues.push({ channelId, code, severity: 'error', place, over: null, problem: null, ...more });
  };
}

/** Nothing but white space and signs of no width (definition 7). */
export const isBlank = (text: string): boolean => normalText(text) === '';

export const wholeText = (text: string): IssuePlace => ({ in: 'text', from: 0, to: text.length });
