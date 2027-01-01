// The sign-in code among the messages of the fake inbox, for the browser tests and the rehearsals.

/** The subject of the sign-in code email (`signInCode.subject` in the English email catalog). */
const SUBJECT = /^Your sign-in code: (\d{6})$/;

/**
 * The code of the newest sign-in code email in `messages` (oldest first), or undefined. Other mail
 * to the same person is passed over: the outbox sends notices on its own time, so one may land
 * after the code (the notice of a support sign-in to every admin did).
 * @param {readonly { subject?: string }[]} messages
 * @returns {string | undefined}
 */
export function newestSignInCode(messages) {
  return messages.map((m) => m.subject?.match(SUBJECT)?.[1]).findLast((code) => code);
}
