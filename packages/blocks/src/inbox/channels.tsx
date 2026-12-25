// The icon and the name of a channel (TUI17, D4): generic icons with the channel's name as text,
// no brand logos. A kind this version does not know gets a neutral icon and its key as the name.
import {
  Camera,
  CircleDot,
  FlaskConical,
  Globe,
  type LucideIcon,
  Mail,
  MessageCircle,
  MessageSquare,
} from 'lucide-react';

const ICONS: Readonly<Record<string, LucideIcon>> = {
  email: Mail,
  whatsapp: MessageCircle,
  messenger: MessageSquare,
  instagram: Camera,
  widget: Globe,
  test: FlaskConical,
};

const known = (kind: string | null): kind is string => kind !== null && Object.hasOwn(ICONS, kind);

/** The key of the kind's name in the namespace `inbox`; null for a kind without one. */
export function channelNameKey(kind: string | null): string | null {
  return known(kind) ? `channel.${kind}` : null;
}

/** The name to show: the catalog's, or the key of a kind this version does not know. */
export function channelName(t: (key: string) => string, kind: string | null): string {
  const key = channelNameKey(kind);
  return key ? t(key) : (kind ?? '');
}

/** Decorative: the name stands beside it, or is given to a screen reader by the caller. */
export function ChannelIcon({ kind }: { kind: string | null }) {
  const Icon = (known(kind) ? ICONS[kind] : undefined) ?? CircleDot;
  return <Icon aria-hidden="true" focusable="false" className="size-4 shrink-0" />;
}
