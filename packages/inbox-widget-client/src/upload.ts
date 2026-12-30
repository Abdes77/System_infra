// The way of one file up to the message that names it: read and hashed, announced, put to the
// signed address. What each lost answer leaves open is remembered here, so that a retry neither
// stores a file twice nor sends one the server cannot have.
//
// The server keeps at most three uploads of a session that no message has taken, and never says so:
// its refusal of a fourth is the same unreadable one as every other. So the client counts those it
// knows of. The signed address is held in memory only, and is part of no error.

import type { MessageList, OwnMessage, WidgetMessageFile } from './messages.ts';
import { PUT_TIMEOUT } from './pace.ts';
import type { ClockPort, PutPort } from './ports.ts';
import { type Failure, type Outcome, type Transport, within } from './transport.ts';
import { UNFINISHED_FILES_MAX, type UploadResponse } from './wire.ts';

export interface UploadPorts {
  put: PutPort;
  /** The SHA-256 of the bytes, 64 hex digits. */
  sha256: (bytes: Uint8Array) => Promise<string>;
}

/** A started upload, as the server and the client know it. */
interface Link extends UploadResponse {
  /** The session that started it: no other can send it. */
  session: number;
  /**
   * `tried`: a `PUT` went out, so the file may be there although no answer said so. `stored`: the
   * file is there, only its message is missing. `refused`: that message was refused once.
   */
  step: 'started' | 'tried' | 'stored' | 'refused';
}

/** A file on its way, until it was sent or nobody can know. */
export interface Upload {
  readonly type: string;
  readonly read: () => Promise<Uint8Array>;
  link?: Link | undefined;
}

/** Runs `go` as soon as a call may go out, unless the attempt was aborted before. */
export type Turn = <T>(go: (bearer: string) => Promise<Outcome<T>>) => Promise<Outcome<T>>;

export interface Uploads {
  /**
   * One attempt to bring a file to the server: `ok` once it is there, else why it is not. `signal`
   * is aborted when the visitor gives the file up, `ended` at the end of the run, which aborts both.
   */
  bring(
    own: OwnMessage,
    signal: AbortSignal,
    ended: AbortSignal,
    turn: Turn,
  ): Promise<Failure | typeof OK>;
  /** What became of the call with the message: whether and how the file may be sent again. */
  answered(own: OwnMessage, kind: Outcome<unknown>['kind']): void;
}

const OK = { kind: 'ok', value: null } as const;

/**
 * `list` knows which session calls go to and whether an earlier one still counts; `serverNow` is the
 * server's time, as the last session call told it.
 */
export function createUploads(
  ports: UploadPorts,
  transport: Transport,
  clock: ClockPort,
  list: MessageList,
  serverNow: () => number,
): Uploads {
  /** The uploads the server holds a place for, as far as is known. */
  let open: Link[] = [];

  return {
    async bring(own, signal, ended, turn) {
      const upload = own.upload as Upload;
      const { name, size } = own.file as WidgetMessageFile;
      const waited = await turn(async () => OK);
      if (waited.kind !== 'ok') return waited;

      let { link } = upload;
      if (link && list.reaches(link.session)) {
        if (link.step === 'stored' || link.step === 'refused') return OK;
        // The server's clock decides: the visitor's may be hours wrong.
        if (Date.parse(link.expiresAt) <= serverNow()) link = undefined;
      } else link = undefined;
      if (!link && open.filter((l) => list.reaches(l.session)).length >= UNFINISHED_FILES_MAX) {
        return { kind: 'too_many_files' };
      }

      let sha256 = '';
      const read = await within<Uint8Array>(clock, PUT_TIMEOUT, signal, async () => {
        const bytes = await upload.read();
        // Changed since it was chosen: the server would refuse it.
        if (bytes.byteLength !== size) return { kind: 'refused' };
        if (!link) sha256 = await ports.sha256(bytes);
        return { kind: 'ok', value: bytes };
      });
      if (read.kind !== 'ok') return { kind: 'invalid_input' };

      if (!link) {
        let session = 0;
        const started = await turn((bearer) => {
          session = list.session();
          // Given up meanwhile it is still waited for: its answer names the place it took.
          return transport.start(bearer, { name, size, type: upload.type, sha256 }, ended);
        });
        if (started.kind !== 'ok') return started;
        link = { ...started.value, session, step: 'started' };
        upload.link = link;
        open.push(link);
        if (!list.reaches(session)) return { kind: 'expired' };
      }

      const { url, headers, step } = link;
      const put = await within<null>(clock, PUT_TIMEOUT, signal, async (stop) => {
        link.step = 'tried';
        const init = { headers: { ...headers }, body: read.value, signal: stop };
        const { status } = await ports.put(url, init);
        // The address takes one file and never a second: refused as such after an earlier `PUT`,
        // that one arrived (412 from a bucket, 409 from the local store).
        return (status >= 200 && status < 300) ||
          (step === 'tried' && (status === 412 || status === 409))
          ? OK
          : { kind: 'server', status };
      });
      if (put.kind === 'ok') link.step = 'stored';
      return put;
    },
    answered(own, kind) {
      const { upload } = own;
      const link = upload?.link;
      if (!upload || !link || kind === 'limited') return;
      if (kind === 'refused' && link.step === 'stored') {
        // Perhaps only this once: the next retry sends the message alone.
        link.step = 'refused';
        return;
      }
      // Sent, or nobody can know, or refused twice: then the bytes were not what they should be, and
      // the server has let go of them.
      open = open.filter((other) => other !== link);
      if (kind === 'refused') upload.link = undefined;
      else own.upload = undefined;
    },
  };
}
