// The sentence above the reply box for a kind of channel (TUI17, QU17.17; track TPO6 adds its kinds
// and their texts), as a key of the namespace `inbox`. Null: nothing has to be said, which is so
// for every kind there is today and for one this version does not know.
const NOTICES: ReadonlyMap<string, string> = new Map();

export function replyNoticeKey(channelKind: string | null): string | null {
  return (channelKind !== null && NOTICES.get(channelKind)) || null;
}
