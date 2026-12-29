// A bucket in memory that keeps versions and decides by an IAM policy, for the questions the import asks
// about its key. What it does is what AWS documents (PutObject, DeleteObject, ListObjectVersions,
// "conditional requests"): the right is looked at first (403 AccessDenied) and the condition after it; a
// delete leaves a marker, also of a name that never was; without the right to list, a file that is not
// there is a 403. Real S3 was never asked.
import { createHash } from 'node:crypto';
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  ListObjectVersionsCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';

export interface Statement {
  Effect: string;
  Action: string | string[];
  Resource: string | string[];
  Condition?: Record<string, Record<string, string | string[]>>;
}
export interface Policy {
  Statement: Statement[];
}

const listOf = (value: string | string[]) => [value].flat();
/** `*` is any text, as in IAM. */
const like = (pattern: string, value: string) =>
  new RegExp(
    `^${pattern
      .split('*')
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}$`,
    's',
  ).test(value);

/** A condition key that the request lacks matches only an operator with `IfExists`. */
function holds(condition: Statement['Condition'], given: Record<string, string | undefined>) {
  return Object.entries(condition ?? {}).every(([operator, keys]) =>
    Object.entries(keys).every(([key, wanted]) => {
      if (!/^StringLike(IfExists)?$/.test(operator) || key !== 's3:prefix')
        throw new Error(`the test's bucket does not know ${operator} on ${key}`);
      const value = given[key];
      if (value === undefined) return operator.endsWith('IfExists');
      return listOf(wanted).some((pattern) => like(pattern, value));
    }),
  );
}

interface Version {
  /** Null for a delete marker. */
  bytes: Uint8Array | null;
}

const failed = (name: string, httpStatusCode: number) =>
  Object.assign(new Error('no'), { name, $metadata: { httpStatusCode } });

export function policyBucket(bucket: string, policy: Policy) {
  const versions = new Map<string, Version[]>();
  const refused: string[] = [];
  const allowed: string[] = [];
  const arn = `arn:aws:s3:::${bucket}`;
  const may = (action: string, key?: string, given = {}) =>
    policy.Statement.some(
      (one) =>
        one.Effect === 'Allow' &&
        listOf(one.Action).some((pattern) => like(pattern, action)) &&
        listOf(one.Resource).some((r) => like(r, key === undefined ? arn : `${arn}/${key}`)) &&
        holds(one.Condition, given),
    );
  const need = (action: string, key?: string, given = {}, named = key ?? '') => {
    const can = may(action, key, given);
    (can ? allowed : refused).push(`${action} ${named}`);
    if (!can) throw failed('AccessDenied', 403);
  };
  const current = (key: string) => versions.get(key)?.at(-1)?.bytes ?? null;
  const add = (key: string, bytes: Uint8Array | null) =>
    versions.set(key, [...(versions.get(key) ?? []), { bytes }]);

  return {
    versions,
    refused,
    allowed,
    add,
    current,
    async send(command: unknown): Promise<unknown> {
      if (command instanceof ListObjectsV2Command || command instanceof ListObjectVersionsCommand) {
        const { Prefix: prefix, MaxKeys = 1000 } = command.input;
        const old = command instanceof ListObjectVersionsCommand;
        const named = prefix === undefined ? 'no prefix' : `prefix=${prefix}`;
        const given = { 's3:prefix': prefix };
        need(old ? 's3:ListBucketVersions' : 's3:ListBucket', undefined, given, named);
        const keys = [...versions.keys()].filter((key) => key.startsWith(prefix ?? '')).sort();
        const found = old ? keys : keys.filter((key) => current(key) !== null);
        const entries = found.slice(0, MaxKeys).map((Key) => ({ Key }));
        return old ? { Versions: entries } : { Contents: entries };
      }
      if (command instanceof PutObjectCommand) {
        const { Key: key = '', Body, IfNoneMatch } = command.input;
        need('s3:PutObject', key);
        if (IfNoneMatch === '*' && current(key) !== null) throw failed('PreconditionFailed', 412);
        add(key, Buffer.from(Body as Uint8Array | string));
        return {};
      }
      if (command instanceof HeadObjectCommand || command instanceof GetObjectCommand) {
        const { Key: key = '' } = command.input;
        need('s3:GetObject', key);
        const bytes = current(key);
        if (bytes === null) {
          const lists = may('s3:ListBucket', undefined, { 's3:prefix': key });
          throw lists ? failed('NoSuchKey', 404) : failed('AccessDenied', 403);
        }
        return {
          ContentLength: bytes.length,
          ChecksumSHA256: createHash('sha256').update(bytes).digest('base64'),
          Body: { transformToByteArray: async () => bytes, destroy() {} },
        };
      }
      if (command instanceof DeleteObjectCommand) {
        const { Key: key = '', IfMatch } = command.input;
        need('s3:DeleteObject', key);
        if (IfMatch === '*' && current(key) === null) throw failed('PreconditionFailed', 412);
        add(key, null);
        return {};
      }
      if (command instanceof DeleteObjectsCommand) {
        for (const { Key: key = '' } of command.input.Delete?.Objects ?? []) {
          need('s3:DeleteObject', key);
          add(key, null);
        }
        return {};
      }
      throw new Error('the test’s bucket does not know this command');
    },
  };
}
