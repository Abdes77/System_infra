// Helpers of the ops-store and writer tests: a fresh folder for the local stand-in, and a fake S3
// client that keeps objects and multipart uploads in memory and records every command it got.
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListMultipartUploadsCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  UploadPartCommand,
} from '@aws-sdk/client-s3';

export const MiB = 1024 * 1024;

/** A new empty folder under the system's temporary folder. */
export const tempDir = (): string => mkdtempSync(join(tmpdir(), 'erp-ops-'));

export const sha256Hex = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');

/** Bytes that do not compress, so gzip members are about as large as their input. */
export const noise = (size: number): Buffer => randomBytes(size);

export interface FakeCommand {
  name: string;
  input: Record<string, unknown>;
}
export interface FakeUpload {
  key: string;
  parts: Map<number, { etag: string; body: Buffer }>;
}
export interface FakeS3 {
  send(command: unknown): Promise<unknown>;
  objects: Map<string, Buffer>;
  uploads: Map<string, FakeUpload>;
  commands: FakeCommand[];
  /** The sizes of the parts of each completed upload, by key. */
  completed: Map<string, number[]>;
}

const failure = (name: string, status: number): Error =>
  Object.assign(new Error(`${name} (fake)`), { name, $metadata: { httpStatusCode: status } });

const MIN_PART = 5 * MiB;

/** A fake S3 client with S3's rules for parts: at least 5 MiB but the last, ETags that must match. */
export function fakeS3(): FakeS3 {
  const objects = new Map<string, Buffer>();
  const uploads = new Map<string, FakeUpload>();
  const commands: FakeCommand[] = [];
  const completed = new Map<string, number[]>();
  let next = 0;
  const bodyOf = (body: unknown): Buffer => Buffer.from(body as Uint8Array);

  async function send(command: unknown): Promise<unknown> {
    const input = (command as { input: Record<string, unknown> }).input;
    const name = (command as object).constructor.name;
    commands.push({ name, input });
    const key = input.Key as string;
    if (command instanceof CreateMultipartUploadCommand) {
      const id = `upload-${++next}`;
      uploads.set(id, { key, parts: new Map() });
      return { UploadId: id };
    }
    if (command instanceof UploadPartCommand) {
      const upload = uploads.get(input.UploadId as string);
      if (!upload || upload.key !== key) throw failure('NoSuchUpload', 404);
      const body = bodyOf(input.Body);
      const etag = `"${createHash('md5').update(body).digest('hex')}"`;
      upload.parts.set(input.PartNumber as number, { etag, body });
      return { ETag: etag };
    }
    if (command instanceof CompleteMultipartUploadCommand) {
      const upload = uploads.get(input.UploadId as string);
      if (!upload || upload.key !== key) throw failure('NoSuchUpload', 404);
      const given = (input.MultipartUpload as { Parts: { PartNumber: number; ETag: string }[] })
        .Parts;
      const bodies: Buffer[] = [];
      given.forEach((p, i) => {
        const part = upload.parts.get(p.PartNumber);
        if (!part || part.etag !== p.ETag) throw failure('InvalidPart', 400);
        if (i > 0 && p.PartNumber <= (given[i - 1] as { PartNumber: number }).PartNumber) {
          throw failure('InvalidPartOrder', 400);
        }
        if (i < given.length - 1 && part.body.byteLength < MIN_PART) {
          throw failure('EntityTooSmall', 400);
        }
        bodies.push(part.body);
      });
      objects.set(key, Buffer.concat(bodies));
      completed.set(
        key,
        bodies.map((b) => b.byteLength),
      );
      uploads.delete(input.UploadId as string);
      return {};
    }
    if (command instanceof AbortMultipartUploadCommand) {
      if (!uploads.delete(input.UploadId as string)) throw failure('NoSuchUpload', 404);
      return {};
    }
    if (command instanceof PutObjectCommand) {
      objects.set(key, bodyOf(input.Body));
      return {};
    }
    if (command instanceof DeleteObjectCommand) {
      objects.delete(key);
      return {};
    }
    if (command instanceof HeadObjectCommand) {
      const body = objects.get(key);
      if (!body) throw failure('NotFound', 404);
      return { ContentLength: body.byteLength };
    }
    if (command instanceof GetObjectCommand) {
      const body = objects.get(key);
      if (!body) throw failure('NoSuchKey', 404);
      let bytes = body;
      const range = /^bytes=(\d+)-(\d+)$/.exec((input.Range as string | undefined) ?? '');
      if (range) {
        const from = Number(range[1]);
        if (from >= body.byteLength) throw failure('InvalidRange', 416);
        bytes = body.subarray(from, Number(range[2]) + 1);
      }
      return { Body: { transformToByteArray: async () => new Uint8Array(bytes) } };
    }
    if (command instanceof ListObjectsV2Command) {
      const prefix = input.Prefix as string;
      return {
        Contents: [...objects.keys()].filter((k) => k.startsWith(prefix)).map((Key) => ({ Key })),
        IsTruncated: false,
      };
    }
    if (command instanceof ListMultipartUploadsCommand) {
      const prefix = input.Prefix as string;
      return {
        Uploads: [...uploads.entries()]
          .filter(([, u]) => u.key.startsWith(prefix))
          .map(([UploadId, u]) => ({ Key: u.key, UploadId })),
        IsTruncated: false,
      };
    }
    if (command instanceof DeleteObjectsCommand) {
      for (const o of (input.Delete as { Objects: { Key: string }[] }).Objects) {
        objects.delete(o.Key);
      }
      return {};
    }
    throw new Error(`fake s3: no ${name}`);
  }

  return { send, objects, uploads, commands, completed };
}
