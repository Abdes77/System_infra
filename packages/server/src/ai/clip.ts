// How a long text is cut in the tool results of the chat (`list_records`), and what
// `propose_update` needs to know about it (`./actions.ts`): a cut text must not overwrite a whole one.

/** Text values longer than this are cut in tool results. */
export const MAX_TEXT = 500;

/** Where a text longer than `MAX_TEXT` is cut: there, or before a surrogate pair it would split. */
export function cutAt(text: string): number {
  const last = text.charCodeAt(MAX_TEXT - 1);
  return last >= 0xd800 && last <= 0xdbff ? MAX_TEXT - 1 : MAX_TEXT;
}

/** `value` with every text in it that is longer than `MAX_TEXT` cut and ending in "…". */
export function clip(value: unknown): unknown {
  if (typeof value === 'string')
    return value.length > MAX_TEXT ? `${value.slice(0, cutAt(value))}…` : value;
  if (Array.isArray(value)) return value.map(clip);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clip(v)]));
  }
  return value;
}
