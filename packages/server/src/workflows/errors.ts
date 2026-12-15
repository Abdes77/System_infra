// The failure of a workflow run (docs/design/part-08.md 2.36, 4.5): a code the run records as
// its `error_code`. Thrown where a run cannot go on (`principalFor`: `principal_gone`,
// `role_gone`); the step job (T08ES03) turns it into a failed step and run. The message is the
// code only: it never holds a record value.

/** The codes of a run that cannot go on; a step runner may fail with its own codes too. */
export type RunFailureCode = 'principal_gone' | 'role_gone' | (string & {});

export class RunFailure extends Error {
  readonly code: RunFailureCode;

  constructor(code: RunFailureCode) {
    super(`workflow run failure: ${code}`);
    this.name = 'RunFailure';
    this.code = code;
  }
}
