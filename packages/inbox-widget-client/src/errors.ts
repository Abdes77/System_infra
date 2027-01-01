export type WidgetErrorCode =
  | 'invalid_input'
  | 'not_started'
  | 'limited'
  | 'refused'
  /** The chat takes nobody for now, whatever the visitor does. */
  | 'closed'
  | 'unreachable'
  | 'server'
  | 'stopped'
  /** Three files of this session were begun and not sent: the server takes no fourth. */
  | 'too_many_files'
  /** The session the file was brought up in ended before its message went out. */
  | 'expired';

export type WidgetErrorField = 'text' | 'name' | 'email' | 'phone' | 'file';

/** What is wrong with a file, seen before any call. */
export type WidgetFileProblem = 'type' | 'size' | 'empty' | 'name';

export interface WidgetErrorDetails {
  field?: WidgetErrorField;
  /** With the field `file`; absent when the file cannot be read or the page cannot send any. */
  problem?: WidgetFileProblem;
  retryAfterMs?: number;
  localId?: string;
}

/**
 * The only error the client raises for something that can happen to a visitor. The message is the
 * code: it never holds the token or anything the visitor typed, and there is no `cause`.
 */
export class WidgetClientError extends Error {
  declare readonly code: WidgetErrorCode;
  declare readonly field?: WidgetErrorField;
  declare readonly problem?: WidgetFileProblem;
  declare readonly retryAfterMs?: number;
  declare readonly localId?: string;

  /** Details that are absent are no members of the error. */
  constructor(code: WidgetErrorCode, details: WidgetErrorDetails = {}) {
    super(code);
    Object.assign(this, { name: 'WidgetClientError', code }, details);
  }
}
