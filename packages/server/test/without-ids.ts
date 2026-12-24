// A test that says a short number (an amount, the end of a card) is nowhere in a text must leave
// the record ids out first: four digits stand in the random part of a UUID by chance about once in
// 2,500 ids, and the test is then red for nothing.
const UUID = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi;

/** `text` with every UUID replaced; what is planted and is no id stays. */
export const withoutIds = (text: string): string => text.replace(UUID, '<id>');
