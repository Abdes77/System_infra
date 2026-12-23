// TikTok's ids: digits, and digits only. They are longer than a JavaScript number can hold, so
// they are text everywhere.

/** 64 bits have at most 20 digits. `0` is how TikTok writes that there is none. */
const ID = /^(?!0+$)\d{1,32}$/;

export const isId = (value: unknown): value is string =>
  typeof value === 'string' && ID.test(value);
