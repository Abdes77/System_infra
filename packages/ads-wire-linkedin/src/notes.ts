// Q41.1004: what is known about each operation, by its name (manager operations as
// `manager.<name>`, the hook as `leadHook`). Each operation brings its own entry.
interface WireNote {
  /** The vendor's documentation page. */
  page: string;
  /** Day the page was read (YYYY-MM-DD). */
  read: string;
  confirmed: boolean;
  note: string;
}

export const WIRE_NOTES: Record<string, WireNote> = {};
