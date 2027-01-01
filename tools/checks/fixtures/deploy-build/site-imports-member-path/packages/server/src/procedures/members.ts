// Stands for a member procedure: no website function may bundle a file under
// packages/server/src/(auth|billing|procedures)/ (design part 20, 5.4).
export const memberProcedure = (): string => 'member';
