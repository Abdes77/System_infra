// A wait for a database that has an end. After the sign-in the driver has no limit of its own, so a
// database that goes silent then is waited for without one.

/** A database did not answer in time. Whether what was asked is so is not known. */
export class NoAnswerError extends Error {
  readonly code = 'NO_ANSWER';
  constructor(limitMs: number) {
    super(`the database gave no answer within ${limitMs / 1000} s`);
    this.name = 'NoAnswerError';
  }
}

/** What `work` gives, or NoAnswerError after `limitMs`; `work` itself is not stopped. */
export async function answerWithin<T>(limitMs: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new NoAnswerError(limitMs)), limitMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
