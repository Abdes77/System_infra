export type WidgetErrorCode =
  | 'invalid_input'
  | 'not_started'
  | 'limited'
  | 'refused'
  | 'unreachable'
  | 'server'
  | 'stopped';

export type WidgetErrorField = 'text' | 'name' | 'email' | 'phone';

export interface WidgetErrorDetails {
  field?: WidgetErrorField;
  retryAfterMs?: number;
  localId?: string;
}

/**
 * The only error the client raises for something that can happen to a visitor. The message is the
 * code: it never holds the token or anything the visitor typed, and there is no `cause`.
 */
export class WidgetClientError extends Error {
  readonly code: WidgetErrorCode;
  readonly field?: WidgetErrorField;
  readonly retryAfterMs?: number;
  readonly localId?: string;

  constructor(code: WidgetErrorCode, details: WidgetErrorDetails = {}) {
    super(code);
    this.name = 'WidgetClientError';
    this.code = code;
    if (details.field !== undefined) this.field = details.field;
    if (details.retryAfterMs !== undefined) this.retryAfterMs = details.retryAfterMs;
    if (details.localId !== undefined) this.localId = details.localId;
  }
}
