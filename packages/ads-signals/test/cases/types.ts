// The shape of the case files (section 4 of the track's contract). A case holds the arguments of one
// call and either the whole answer or the whole message of the `TypeError`. The files hold data and
// small builders only and import nothing of `src`.
export interface Case {
  /** Unique within its file; it is the title of the test. */
  name: string;
  args: unknown[];
  result?: unknown;
  throws?: string;
}
