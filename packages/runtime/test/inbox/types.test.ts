// The types of `useInbox()` in `@erp/blocks` and those of the contract are the same both ways:
// blocks import no API contract, so `pnpm typecheck` fails here on a drift (as
// `TIMELINE_ENTRY_MATCHES_CONTRACT` in `src/data/timeline.ts`).
import type {
  InboxAiState,
  InboxConversationItem,
  InboxConversationStatus,
  InboxFile,
  InboxInput,
  InboxLeadFilter,
  InboxLeadItem,
  InboxMessageItem,
  InboxReplyOptions,
} from '@erp/blocks';
import { expect, it } from 'vitest';
import type { InboxApi } from '../../src/data/inbox.ts';
import type { RuntimeApi } from '../../src/index.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Fn = (...args: never[]) => Promise<unknown>;
type Out<F extends Fn> = Awaited<ReturnType<F>>;
type In<F extends Fn> = NonNullable<Parameters<F>[0]>;
type Leads = InboxApi['leads'];
type Conversations = InboxApi['conversations'];
type Messages = InboxApi['messages'];
type FilesApi = NonNullable<RuntimeApi['files']>;
type Filter = NonNullable<In<Leads['list']>['filter']>;
type Channel = NonNullable<InboxMessageItem['channel']>;

const SAME: {
  lead: Same<InboxLeadItem, Out<Leads['list']>['items'][number]>;
  message: Same<InboxMessageItem, Out<Leads['timeline']>['items'][number]>;
  sent: Same<InboxMessageItem, Out<Messages['send']>>;
  conversation: Same<InboxConversationItem, Out<Conversations['list']>['items'][number]>;
  assigned: Same<InboxConversationItem, Out<Conversations['assign']>>;
  status: Same<InboxConversationStatus, In<Conversations['setStatus']>['status']>;
  replyOptions: Same<InboxReplyOptions, Out<Conversations['replyOptions']>>;
  aiState: Same<InboxAiState, Omit<Out<Conversations['takeOver']>, 'id'>>;
  released: Same<InboxAiState['aiState'], Out<Conversations['release']>['aiState']>;
  file: Same<InboxFile, Out<FilesApi['info']>['files'][number]>;
  // A filter names its channel by any text, as a control gives it; the kinds are the contract's.
  filter: Same<Omit<InboxLeadFilter, 'channel'>, Omit<Filter, 'channel'>>;
  channel: Same<Channel, NonNullable<Filter['channel']>>;
  // A template is sent without its `preview`.
  template: Same<
    Omit<Extract<InboxInput, { template: unknown }>['template'], 'preview'>,
    Required<NonNullable<In<Messages['send']>['template']>>
  >;
} = {
  lead: true,
  message: true,
  sent: true,
  conversation: true,
  assigned: true,
  status: true,
  replyOptions: true,
  aiState: true,
  released: true,
  file: true,
  filter: true,
  channel: true,
  template: true,
};

it('the types of the inbox are the contract’s', () => {
  expect(Object.values(SAME).every(Boolean)).toBe(true);
});
