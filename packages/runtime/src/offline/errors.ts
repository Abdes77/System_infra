// The two errors the queue gives locally, before anything is sent (design 2.11, Q21.2, Q21.3).
// They are data errors like any other, so a form shows them as it shows an API error; the
// message is the stable code and the text a view shows is the catalog key `textKey`.
import { RuntimeDataError } from '../data/errors.ts';
import { OFFLINE_QUEUE_TEXT } from './texts.ts';

/** The queue holds `QUEUE_MAX_ITEMS` items or `QUEUE_MAX_BYTES` bytes; nothing was written. */
export class QueueFullError extends RuntimeDataError {
  readonly textKey = OFFLINE_QUEUE_TEXT.full;
  /** Items waiting to be sent (the `count` of the plural text). */
  readonly count: number;
  constructor(count: number) {
    super('QUEUE_FULL', 'QUEUE_FULL');
    this.name = 'QueueFullError';
    this.count = count;
  }
}

/** The record's latest queued command is a remove: the record is gone on this device. */
export class QueueRecordGoneError extends RuntimeDataError {
  readonly textKey = OFFLINE_QUEUE_TEXT.recordGone;
  constructor() {
    super('QUEUE_RECORD_GONE', 'QUEUE_RECORD_GONE');
    this.name = 'QueueRecordGoneError';
  }
}
