// How long a vendor asks to wait before the next request, from the header of its answer.

const MAX_RETRY_AFTER_SECONDS = 86_400;

/** The three forms of an HTTP date (RFC 9110 5.6.7); the last one names no zone and is UTC too. */
const HTTP_DATES = [
  /^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/,
  /^[A-Z][a-z]{2,5}day, \d{2}-[A-Z][a-z]{2}-\d{2} \d{2}:\d{2}:\d{2} GMT$/,
  /^[A-Z][a-z]{2} [A-Z][a-z]{2} [ \d]\d \d{2}:\d{2}:\d{2} \d{4}$/,
];

/**
 * The seconds a `Retry-After` header asks to wait, a number or an HTTP date; undefined when it is
 * neither, or when none are left.
 */
export function retryAfterOf(value: string | undefined): number | undefined {
  const text = value?.trim() ?? '';
  let seconds = 0;
  if (/^\d{1,12}(\.\d{1,9})?$/.test(text)) seconds = Number(text);
  else if (HTTP_DATES.some((form) => form.test(text)))
    seconds = (Date.parse(text.endsWith('GMT') ? text : `${text} GMT`) - Date.now()) / 1000;
  return seconds > 0 ? Math.min(Math.ceil(seconds), MAX_RETRY_AFTER_SECONDS) : undefined;
}
