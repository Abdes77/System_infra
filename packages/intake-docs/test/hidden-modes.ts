/** What hidden-tasks.ts does in the place of the look at a drawn page, by the number of the page: the
 * look as it is, one that has no time left, and three that never end by an answer. */
export const PAGE = { plain: 1, late: 2, loop: 3, memory: 4, crash: 5 } as const;
