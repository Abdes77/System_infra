// An S3 bucket in memory for the tests of the `s3` driver and of the live check: a `client` with
// `send(command)` for HeadObject, GetObject, ListObjectsV2 and DeleteObject, and the `upload`
// function the driver takes. Every command sent and every upload is recorded. Errors look like
// the SDK's: a name and `$metadata.httpStatusCode`.
import { Readable } from 'node:stream';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3';

type Params = Record<string, unknown> & { Bucket: string; Key: string; Body: unknown };
type Stored = { body: Buffer; versionId: string; params: Params };
type Outcome = 'deny' | 'allow' | 'error';

export function awsError(name: string, status: number, message: string): Error {
  return Object.assign(new Error(message), { name, $metadata: { httpStatusCode: status } });
}

async function bytesOf(body: unknown): Promise<Buffer> {
  if (typeof body === 'string') return Buffer.from(body);
  if (Buffer.isBuffer(body) || body instanceof Uint8Array) return Buffer.from(body);
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Buffer>) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

export function fakeS3({ bucket = 'erp-copies', pageSize = 1000 } = {}) {
  const objects = new Map<string, Stored>();
  const sent: { name: string; input: Record<string, unknown> }[] = [];
  const uploads: Params[] = [];
  const state = {
    /** What a delete without version id does. */
    deletePlain: 'deny' as Outcome,
    /** What a delete with a version id does. */
    deleteVersion: 'deny' as Outcome,
    /** Changes the bytes GetObject answers with. */
    tamper: null as null | ((key: string, body: Buffer) => Buffer),
    /** Thrown by the next send, instead of answering. */
    failNext: null as null | Error,
  };
  let version = 0;

  const client = {
    async send(command: { input: Record<string, unknown> }) {
      const input = command.input;
      sent.push({ name: command.constructor.name, input });
      if (state.failNext) {
        const e = state.failNext;
        state.failNext = null;
        throw e;
      }
      if (input.Bucket !== bucket) throw awsError('NoSuchBucket', 404, 'The bucket does not exist');
      const key = String(input.Key ?? '');
      if (command instanceof HeadObjectCommand) {
        const o = objects.get(key);
        if (!o) throw awsError('NotFound', 404, 'UnknownError');
        return {
          ContentLength: o.body.length,
          ObjectLockMode: o.params.ObjectLockMode,
          ObjectLockRetainUntilDate: o.params.ObjectLockRetainUntilDate,
          VersionId: o.versionId,
        };
      }
      if (command instanceof GetObjectCommand) {
        const o = objects.get(key);
        if (!o) throw awsError('NoSuchKey', 404, 'The specified key does not exist.');
        const bytes = state.tamper ? state.tamper(key, o.body) : o.body;
        return {
          Body: Object.assign(Readable.from([bytes]), {
            transformToByteArray: async () => new Uint8Array(bytes),
          }),
        };
      }
      if (command instanceof ListObjectsV2Command) {
        const prefix = String(input.Prefix ?? '');
        const keys = [...objects.keys()].filter((k) => k.startsWith(prefix)).sort();
        const start = input.ContinuationToken ? Number(input.ContinuationToken) : 0;
        const page = keys.slice(start, start + pageSize);
        const more = start + pageSize < keys.length;
        return {
          Contents: page.map((Key) => ({ Key })),
          IsTruncated: more,
          ...(more ? { NextContinuationToken: String(start + pageSize) } : {}),
        };
      }
      if (command instanceof DeleteObjectCommand) {
        const outcome = input.VersionId ? state.deleteVersion : state.deletePlain;
        if (outcome === 'deny') throw awsError('AccessDenied', 403, 'Access Denied');
        if (outcome === 'error') throw awsError('InternalError', 500, 'We encountered an error');
        if (input.VersionId) objects.delete(key);
        return input.VersionId ? { VersionId: input.VersionId } : { DeleteMarker: true };
      }
      throw new Error(`the fake bucket does not answer ${command.constructor.name}`);
    },
  };

  async function upload(params: Params) {
    uploads.push(params);
    if (params.Bucket !== bucket) throw awsError('NoSuchBucket', 404, 'The bucket does not exist');
    const body = await bytesOf(params.Body);
    if (params.IfNoneMatch === '*' && objects.has(params.Key)) {
      throw awsError(
        'PreconditionFailed',
        412,
        'At least one of the pre-conditions you specified did not hold',
      );
    }
    version += 1;
    objects.set(params.Key, { body, versionId: `v${version}`, params });
    return { Bucket: params.Bucket, Key: params.Key, VersionId: `v${version}` };
  }

  /** Puts an object as if an earlier run had written it. */
  function seed(key: string, body: string, retainUntil = new Date('2099-01-01T00:00:00Z')) {
    version += 1;
    objects.set(key, {
      body: Buffer.from(body),
      versionId: `v${version}`,
      params: { Bucket: bucket, Key: key, Body: body, ObjectLockRetainUntilDate: retainUntil },
    });
  }

  return { bucket, client, upload, objects, sent, uploads, state, seed };
}
