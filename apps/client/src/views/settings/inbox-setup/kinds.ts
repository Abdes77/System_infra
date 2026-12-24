// The kinds of channel: the feature key that switches each on, its icon and its words. `form(kind)`
// is the one way to the form that adds a kind: the steps that build the forms put theirs into
// `FORMS`, and until a kind has one it is not offered.
import { Camera, FlaskConical, Globe, Mail, MessageCircle, MessagesSquare } from 'lucide-react';
import type { ComponentType, RefObject } from 'react';
import type { api } from '../../../api';
import type { PageMe } from '../../../page-chunk';
import { MailboxForm } from './mailbox/MailboxForm';
import { TestChannelForm } from './test-channel/TestChannelForm';

export type Channel = Awaited<ReturnType<typeof api.inbox.channels.list>>['items'][number];
export type ChannelKind = Channel['kind'];

export const CHANNEL_KINDS = {
  email: { feature: 'inbox.email', icon: Mail },
  test: { feature: 'inbox.test', icon: FlaskConical },
  whatsapp: { feature: 'inbox.whatsapp', icon: MessageCircle },
  messenger: { feature: 'inbox.meta', icon: MessagesSquare },
  instagram: { feature: 'inbox.meta', icon: Camera },
  widget: { feature: 'inbox.widget', icon: Globe },
} as const satisfies Record<ChannelKind, { feature: string; icon: unknown }>;

/** The catalog keys of a kind: its word and the sentence on what it is. */
export const kindWord = (kind: ChannelKind) => `kinds.${kind}.name`;
export const kindText = (kind: ChannelKind) => `kinds.${kind}.text`;

/** What a kind's form is drawn with: it closes itself and gives the focus to `returnFocus`. */
export interface ChannelFormProps {
  kind: ChannelKind;
  /** The channel to edit; without it the form adds one. */
  channel?: Channel | undefined;
  me: PageMe;
  returnFocus: RefObject<HTMLElement | null>;
  onClose: () => void;
}

export const FORMS: Partial<Record<ChannelKind, ComponentType<ChannelFormProps>>> = {
  email: MailboxForm,
  test: TestChannelForm,
};

export const form = (kind: ChannelKind): ComponentType<ChannelFormProps> | undefined => FORMS[kind];

export const isInPlan = (kind: ChannelKind, features: readonly string[]): boolean =>
  features.includes(CHANNEL_KINDS[kind].feature);

/** The kinds "Add a channel" offers: in the plan, and with a form to add one. */
export const offeredKinds = (features: readonly string[]): ChannelKind[] =>
  (Object.keys(CHANNEL_KINDS) as ChannelKind[]).filter(
    (kind) => isInPlan(kind, features) && form(kind) !== undefined,
  );
