// The name of the job that notifies the people a new comment concerns (docs/design/part-07.md
// 4.5). Only the name lives here: the job and its enqueue live with the server's other jobs,
// which this folder never imports, so the comment store never loads the sign-in code the job
// needs.

/** Job `comments.notify` (queue `interactive`, payload `{ commentId }`). */
export const COMMENTS_NOTIFY_JOB = 'comments.notify';
