// The body of a rule whose signature is final and whose step has not come yet (TIP9S01). It takes the
// arguments so that they count as used. TIP9S07a deletes this file when no rule file calls it any more.
export function pending(step: string, ...used: unknown[]): never {
  throw new Error(`not built yet: ${step} (${used.length} arguments)`);
}
