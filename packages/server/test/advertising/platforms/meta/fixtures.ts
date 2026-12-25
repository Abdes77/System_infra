// The wire's recorded fixtures, read by path (Q41.1504), with the names `fields.json` uses.
import { readdirSync, readFileSync } from 'node:fs';
import { metaAds, metaInstagram, metaLeadSubscription, wire } from '@erp/ads-wire-meta';
import type { WireContext, WireOperation } from '../../../../../ads-wire-meta/src/wire.ts';
import { defaultContext } from '../../../../../ads-wire-meta/test/conformance/context.ts';

export type FixtureKind = 'build' | 'answer' | 'error';

export interface WireFixture {
  /** By the name of `fields.json`: those of the manager start with `manager.`. */
  operation: string;
  /** `createAd/build-image.json`. */
  file: string;
  kind: FixtureKind;
  ctx: WireContext;
  input: Record<string, unknown>;
  /** Of a `build` fixture: the body as the object that is written, not as text. */
  request?: {
    method: string;
    url: string;
    headers: Record<string, string>;
    body?: unknown;
    secrets: string[];
    maxRequestBytes?: number;
    maxResponseBytes?: number;
  };
  /** Of an `answer` or `error` fixture, as written; `bodyText` where the body is no JSON. */
  response?: {
    status: number;
    headers: Record<string, string>;
    body?: unknown;
    bodyText?: string;
  };
  value?: unknown;
  error?: unknown;
}

export type AnyOperation = WireOperation<Record<string, unknown>, unknown>;

/** The 27 operations of an account, the four of the manager and the nine extras. */
export const allOperations: ReadonlyMap<string, AnyOperation> = new Map(
  [
    ...Object.entries(wire.operations),
    ...Object.entries(wire.manager ?? {}).map(([name, op]) => [`manager.${name}`, op] as const),
    ...Object.entries(metaAds),
    ...Object.entries(metaInstagram),
    ...Object.entries(metaLeadSubscription),
  ].map(([name, op]) => [name, op as unknown as AnyOperation]),
);

const root = new URL('../../../../../ads-wire-meta/test/fixtures/', import.meta.url);

const bytes = (_key: string, part: unknown): unknown => {
  const text = (part as { $bytes?: unknown } | null)?.$bytes;
  return typeof text === 'string' ? new Uint8Array(Buffer.from(text, 'base64')) : part;
};

function read(directory: string, file: string): WireFixture {
  const operation = allOperations.has(directory) ? directory : `manager.${directory}`;
  const kind = (['build', 'answer', 'error'] as const).find((one) => file.startsWith(one));
  if (!allOperations.has(operation) || !kind) {
    throw new Error(`${directory}/${file} is no fixture of a known operation`);
  }
  const text = readFileSync(new URL(`${directory}/${file}`, root), 'utf8');
  const { ctx, input, request, response, value, error } = JSON.parse(text, bytes) as WireFixture;
  return {
    operation,
    file: `${directory}/${file}`,
    kind,
    ctx: { ...defaultContext, ...ctx },
    input,
    ...(request === undefined ? {} : { request }),
    ...(response === undefined ? {} : { response }),
    ...(value === undefined ? {} : { value }),
    ...(error === undefined ? {} : { error }),
  };
}

/** Every fixture of the wire, by operation and file name. */
export const wireFixtures: readonly WireFixture[] = readdirSync(root)
  .sort()
  .flatMap((directory) =>
    readdirSync(new URL(`${directory}/`, root))
      .sort()
      .map((file) => read(directory, file)),
  );
