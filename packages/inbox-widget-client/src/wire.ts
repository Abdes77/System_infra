// Paths, limits and body shapes of the website chat's routes as the server has them
// (autobuild/archive/TWEM/steps/TWEM-wire.md, and the lines "contract drift:" of docs/DECISIONS.md where the
// page is wrong). No behaviour. The server's own values are compared with these in
// packages/server/test/inbox/widget/client-contract.test.ts.

export const SESSION_PATH = '/api/inbox/widget/session';
export const MESSAGES_PATH = '/api/inbox/widget/messages';

/** Longest message text after trimming. Like every length here in code points: an emoji is one. */
export const TEXT_MAX = 2000;
export const NAME_MAX = 80;
export const EMAIL_MAX = 254;
export const PHONE_MIN = 5;
export const PHONE_MAX = 25;

/** The largest file, 25 MiB. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** Longest file name an upload start takes. */
export const FILE_NAME_MAX = 1024;
/** Most uploads of a session that no message has taken. */
export const UNFINISHED_FILES_MAX = 3;
/** How long the signed address of an upload works. */
export const UPLOAD_TTL_MS = 10 * 60 * 1000;

/** Most items in one list answer. */
export const LIST_LIMIT = 100;
/** Longest cursor the server takes back as `after`. */
export const AFTER_MAX = 200;
/** What the client's own ids begin with, for a message no server has given an id yet. */
export const LOCAL_ID = 'local:';
export const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
export const TOKEN_MAX_LENGTH = 2000;
export const KEY_PATTERN = /^wpk_[A-Za-z0-9]{24}$/;

export const NEW_SESSIONS_PER_HOUR = 10;
export const SESSION_PATH_CALLS_PER_MINUTE = 20;
export const MESSAGES_PER_MINUTE = 30;

export const VISIBLE_AUTHORS = ['customer', 'member', 'ai'] as const;
export type WidgetAuthor = (typeof VISIBLE_AUTHORS)[number];

export interface SessionRequest {
  key: string;
  token?: string;
  name?: string;
  email?: string;
  phone?: string;
}

export interface SessionResponse {
  token: string;
  greeting: string;
  /** ISO instant. */
  expiresAt: string;
  resumed: boolean;
}

export interface PostResponse {
  messageId: string;
}

export interface UploadRequest {
  name: string;
  /** Bytes. */
  size: number;
  type: string;
  /** 64 hex digits. */
  sha256: string;
}

/** A started upload, with the members of the answer's `upload` beside the rest. */
export interface UploadResponse {
  fileId: string;
  /** The signed address, complete. */
  url: string;
  /** What the `PUT` has to send, exactly. */
  headers: Record<string, string>;
  /** ISO instant: when the address stops working. */
  expiresAt: string;
}

export interface WidgetListItem {
  id: string;
  author: WidgetAuthor;
  body: string;
  /** ISO instant: the message's own time. */
  at: string;
}

export interface ListResponse {
  items: WidgetListItem[];
  cursor: string;
}
