// The compiled codecs of the pictures (Q45.1804): five WebAssembly files, read and compiled at the
// first call and kept for the process. safe.ts hands each thread the ones it needs, so a thread
// reads no file. Loading this module reads, resolves and compiles nothing: an app without the files
// starts as usual.
import { readFile } from 'node:fs/promises';

/**
 * Where a codec lies in its package. In a hosted function, which has no packages, it is
 * `wasm/<name>.wasm` beside the bundle: `FUNCTION_FILES` of tools/build/functions.mjs names the same.
 */
const FILES = {
  png: '@jsquash/png/codec/pkg/squoosh_png_bg.wasm',
  jpeg: '@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm',
  webp: '@jsquash/webp/codec/dec/webp_dec.wasm',
  encode: '@jsquash/webp/codec/enc/webp_enc_simd.wasm',
  resize: '@jsquash/resize/lib/resize/pkg/squoosh_resize_bg.wasm',
} as const;

type CodecName = keyof typeof FILES;
export type Codecs = Readonly<Record<CodecName, WebAssembly.Module>>;

const NAMES = Object.keys(FILES) as CodecName[];
/** Compiled, or being compiled for whoever asks meanwhile. One that failed does not stay. */
const kept = new Map<CodecName, Promise<WebAssembly.Module>>();

async function load(path: string): Promise<WebAssembly.Module> {
  const beside = new URL(`./wasm/${path.slice(path.lastIndexOf('/') + 1)}`, import.meta.url);
  const bytes = await readFile(beside).catch(() => readFile(new URL(import.meta.resolve(path))));
  return WebAssembly.compile(bytes);
}

function codec(name: CodecName): Promise<WebAssembly.Module> {
  const known = kept.get(name);
  if (known) return known;
  const asked = load(FILES[name]);
  kept.set(name, asked);
  asked.catch(() => kept.delete(name));
  return asked;
}

/**
 * All five, or undefined while one is missing or does not compile; never rejects. What failed is
 * read again at the next call, what is there is not.
 */
export async function codecs(): Promise<Codecs | undefined> {
  // Settled, not all: a call that comes after this answer must not meet a failure from before it.
  const asked = await Promise.allSettled(NAMES.map(codec));
  const found: Partial<Record<CodecName, WebAssembly.Module>> = {};
  for (const [i, one] of asked.entries()) {
    if (one.status === 'rejected') return undefined;
    found[NAMES[i] as CodecName] = one.value;
  }
  return found as Codecs;
}
