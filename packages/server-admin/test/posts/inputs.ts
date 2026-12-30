/**
 * Inputs the two changing procedures of `posts.*` refuse (`VALIDATION`), for the tests that call every
 * procedure of the staff contract on the shared `erp_test`: a valid one, sent as owner, would switch
 * posting off or set a ceiling for every file that runs beside them.
 */
export const REFUSED_POSTS: Readonly<Record<string, Record<string, unknown>>> = {
  'posts.switch': { scope: 'nobody', off: true, reason: 'refused by its scope', staffId: 'nobody' },
  'posts.costs.set': {
    purpose: 'x',
    month: 'never',
    ceilingMicroUsd: null,
    rev: 0,
    staffId: 'nobody',
  },
};
