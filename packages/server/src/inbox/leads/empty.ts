/** Whether a stored value of a lead's record is none: for the merge and the assessment's write. */
export const isEmpty = (value: unknown) => value === undefined || value === null || value === '';
