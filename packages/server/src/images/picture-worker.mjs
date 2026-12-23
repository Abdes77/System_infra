// The thread of safe.ts: one job, one answer, then the parent ends it. `decode` turns the bytes of
// a foreign file into pixels, `make` turns pixels into WebP files; they run in separate threads, so
// the first gives its memory back and the second never sees the foreign file. Plain JavaScript,
// because a thread of a hosted function has no TypeScript. It gets bytes and numbers only.
import { existsSync, readFileSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { crc32 } from 'node:zlib';

const job = workerData;
let refused = false;
let limit = job.wasmBytes;
/** What the codec holds since it last grew. */
let grown = 0;

// JPEG and WebP grow their memory through this function: past the limit they get none.
const grow = WebAssembly.Memory.prototype.grow;
WebAssembly.Memory.prototype.grow = function (pages) {
  const size = this.buffer.byteLength + pages * 65_536;
  if (size > limit) {
    refused = true;
    throw new RangeError('picture_memory');
  }
  grown = size;
  return grow.call(this, pages);
};

// Node 22 has no ImageData; this one keeps the buffer it is given.
globalThis.ImageData = class ImageData {
  constructor(data, width, height) {
    this.data = data;
    this.width = width;
    this.height = height;
  }
};

/** A compiled `.wasm` file: beside this file in a hosted function, else from its package. */
function wasm(path) {
  const beside = new URL(`./${path.slice(path.lastIndexOf('/') + 1)}`, import.meta.url);
  const url = existsSync(beside) ? beside : new URL(import.meta.resolve(`@jsquash/${path}`));
  return new WebAssembly.Module(readFileSync(url));
}

const KEPT = new Set(
  (
    'Object Array Number String Boolean Symbol BigInt Math Date JSON Promise Map Set WeakMap ' +
    'WeakSet Reflect Error RangeError TypeError ReferenceError SyntaxError globalThis undefined NaN ' +
    'Infinity isNaN isFinite parseInt parseFloat ArrayBuffer DataView Int8Array Uint8Array ' +
    'Uint8ClampedArray Int16Array Uint16Array Int32Array Uint32Array Float32Array Float64Array ' +
    'BigInt64Array BigUint64Array WebAssembly ImageData'
  ).split(' '),
);

/**
 * Before a codec gets anything foreign: codecs can ask for any global by its name. What leads to
 * files, the network or new code is taken away, so one that was taken over finds plain values only.
 */
function lockDown() {
  for (const name of Object.getOwnPropertyNames(globalThis)) {
    if (!KEPT.has(name)) delete globalThis[name];
  }
  for (const f of [() => {}, async () => {}, function* () {}, async function* () {}]) {
    Object.defineProperty(Object.getPrototypeOf(f), 'constructor', { value: undefined });
  }
}

// ---------- decoding ----------

const nameOf = (name) => [...name].reduce((sum, c) => sum * 256 + c.charCodeAt(0), 0);
const IHDR = nameOf('IHDR');
const PLTE = nameOf('PLTE');
const TRNS = nameOf('tRNS');
const IDAT = nameOf('IDAT');
const IEND = nameOf('IEND');

/**
 * The PNG with only what makes the picture, the image data in one chunk; throws when it is broken.
 * A file can have hundreds of thousands of chunks, so none of them is kept as an object.
 */
function rebuiltPng(file) {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const single = new Map();
  let packed = 0;
  let last = 0;
  for (let at = 8, name = 0; name !== IEND; ) {
    const size = view.getUint32(at);
    const end = at + 8 + size;
    if (end + 4 > file.byteLength) throw new Error('chunk');
    name = view.getUint32(at + 4);
    if (at === 8 && name !== IHDR) throw new Error('first');
    if (name === IHDR || name === PLTE || name === TRNS || name === IDAT) {
      if (crc32(file.subarray(at + 4, end)) !== view.getUint32(end)) throw new Error('sum');
      if (single.has(name)) throw new Error('twice');
      if (name === IDAT) packed += size;
      else single.set(name, file.subarray(at + 8, end));
    }
    last = at;
    at = end + 4;
  }
  const sizeOf = (name) => single.get(name)?.length ?? 0;
  if (sizeOf(IHDR) !== 13 || packed === 0) throw new Error('missing');
  if (sizeOf(PLTE) > 768 || sizeOf(TRNS) > 256) throw new Error('palette');

  const chunks = single.size + 2;
  const out = new Uint8Array(8 + 12 * chunks + 13 + sizeOf(PLTE) + sizeOf(TRNS) + packed);
  const write = new DataView(out.buffer);
  out.set(file.subarray(0, 8));
  let to = 8;
  const chunk = (name, size, fill) => {
    write.setUint32(to, size);
    write.setUint32(to + 4, name);
    fill(to + 8);
    const end = to + 8 + size;
    write.setUint32(end, crc32(out.subarray(to + 4, end)));
    to = end + 4;
  };
  for (const name of [IHDR, PLTE, TRNS]) {
    const data = single.get(name);
    if (data) chunk(name, data.length, (at) => out.set(data, at));
  }
  chunk(IDAT, packed, (start) => {
    let next = start;
    for (let at = 8; at < last; at += 12 + view.getUint32(at)) {
      if (view.getUint32(at + 4) !== IDAT) continue;
      const data = file.subarray(at + 8, at + 8 + view.getUint32(at));
      out.set(data, next);
      next += data.length;
    }
  });
  chunk(IEND, 0, () => {});
  return out.buffer;
}

async function decoded({ kind, file }) {
  if (kind === 'png') {
    const { init, decode } = await import('@jsquash/png/decode.js');
    await init(wasm('png/codec/pkg/squoosh_png_bg.wasm'));
    const rebuilt = rebuiltPng(file);
    release(file);
    lockDown();
    return decode(rebuilt);
  }
  // The turn of a JPEG is not asked of its decoder: that would need the whole picture twice.
  const codec =
    kind === 'jpeg'
      ? await import('@jsquash/jpeg/decode.js')
      : await import('@jsquash/webp/decode.js');
  const path = kind === 'jpeg' ? 'jpeg/codec/dec/mozjpeg_dec.wasm' : 'webp/codec/dec/webp_dec.wasm';
  await codec.init(wasm(path));
  lockDown();
  return codec.default(file);
}

async function decodeJob() {
  const { width, height, to } = job;
  const { data, width: w, height: h } = await decoded(job);
  if (w !== width || h !== height || data.byteLength !== w * h * 4) throw new Error('sides');
  // The smaller picture stands at the start of the same buffer: here is no room for a second one.
  if (to.width !== w || to.height !== h) shrink(data, w, h, to.width, to.height);
  return data.buffer;
}

// ---------- pixels ----------

/**
 * Gives the memory of a buffer back at once. Never `transfer` to another size: V8 ends the whole
 * process when that is asked of a buffer that came from another thread.
 */
function release(px) {
  px.buffer.transfer(0);
}

/** The first `size` bytes in a buffer of their own; the old one is given back. */
function cut(px, size) {
  if (px.buffer.byteLength === size) return px;
  const small = px.slice(0, size);
  release(px);
  return small;
}

function hasAlpha(px) {
  for (let i = 3; i < px.length; i += 4) if (px[i] !== 255) return true;
  return false;
}

/**
 * Makes the picture smaller in its own buffer: every new pixel is the mean of the area it covers,
 * each colour counted by its alpha. Takes no memory, for any size; used while the picture is large.
 */
function shrink(px, w, h, w2, h2, alpha = hasAlpha(px)) {
  const row = new Float64Array((w2 + 1) * 4);
  const sum = new Float64Array(w2 * 4);
  const across = w2 / w;
  const down = h2 / h;
  // Of every column: where it goes, and how much of it; the rest goes to the next one.
  const goes = new Int32Array(w);
  const part = new Float64Array(w);
  for (let x = 0; x < w; x += 1) {
    const to = Math.min(w2 - 1, Math.floor(x * across + 1e-9));
    goes[x] = to * 4;
    part[x] = Math.min(1, (to + 1 - x * across) / across);
    if (part[x] > 1 - 1e-6) part[x] = 1;
  }
  const add = (share) => {
    for (let i = 0; i < sum.length; i += 1) sum[i] += row[i] * share;
  };
  const write = (y2) => {
    let at = y2 * w2 * 4;
    for (let i = 0; i < sum.length; i += 4, at += 4) {
      const a = sum[i + 3];
      px[at] = a > 0 ? sum[i] / a : 0;
      px[at + 1] = a > 0 ? sum[i + 1] / a : 0;
      px[at + 2] = a > 0 ? sum[i + 2] / a : 0;
      px[at + 3] = alpha ? a * across * down : 255;
    }
    sum.fill(0);
  };
  let y2 = 0;
  for (let y = 0, i = 0; y < h; y += 1) {
    row.fill(0);
    for (let x = 0; x < w; x += 1, i += 4) {
      const to = goes[x];
      const p = part[x];
      const a = alpha ? px[i + 3] : 1;
      const r = px[i] * a;
      const g = px[i + 1] * a;
      const b = px[i + 2] * a;
      row[to] += r * p;
      row[to + 1] += g * p;
      row[to + 2] += b * p;
      row[to + 3] += a * p;
      if (p < 1) {
        const q = 1 - p;
        row[to + 4] += r * q;
        row[to + 5] += g * q;
        row[to + 6] += b * q;
        row[to + 7] += a * q;
      }
    }
    const share = y2 === h2 - 1 ? 1 : Math.min(1, (y2 + 1 - y * down) / down);
    add(share);
    if (y2 < h2 - 1 && (y + 1) * down >= y2 + 1 - 1e-9) {
      write(y2);
      y2 += 1;
      if (share < 1 - 1e-6) add(1 - share);
    }
  }
  write(y2);
}

/** The picture turned the way its EXIF orientation (2 to 8) says, in a buffer of its own. */
function turned(px, w, h, orientation) {
  const from = new Uint32Array(px.buffer);
  const swap = orientation >= 5;
  const [w2, h2] = swap ? [h, w] : [w, h];
  const mirrorX = [2, 3, 7, 8].includes(orientation);
  const mirrorY = [3, 4, 6, 7].includes(orientation);
  const start = (mirrorX ? w - 1 : 0) + (mirrorY ? (h - 1) * w : 0);
  const stepX = mirrorX ? -1 : 1;
  const stepY = mirrorY ? -w : w;
  const [right, below] = swap ? [stepY, stepX] : [stepX, stepY];
  const out = new Uint32Array(from.length);
  // In squares: walking down whole columns of a large picture misses the cache at every step.
  for (let top = 0; top < h2; top += 64) {
    for (let left = 0; left < w2; left += 64) {
      const bottom = Math.min(h2, top + 64);
      const end = Math.min(w2, left + 64);
      for (let y = top; y < bottom; y += 1) {
        let at = start + left * right + y * below;
        for (let x = left; x < end; x += 1, at += right) out[y * w2 + x] = from[at];
      }
    }
  }
  release(px);
  return { px: new Uint8ClampedArray(out.buffer), w: w2, h: h2 };
}

function multiply(px) {
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3] / 255;
    px[i] *= a;
    px[i + 1] *= a;
    px[i + 2] *= a;
  }
}

function divide(px) {
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3] === 0 ? 0 : 255 / px[i + 3];
    px[i] *= a;
    px[i + 1] *= a;
    px[i + 2] *= a;
  }
}

// ---------- making the files ----------

// What the encoder takes for a pixel at most, measured on noise: method 4 keeps a list of all it will
// write, method 2 does not, and is quicker. Transparency is packed without loss, and that alone takes
// more than either: 48 on noise, 31 to 38 on a soft one.
const FULL = { method: 4, bytes: 29 };
const LEAN = { method: 2, bytes: 17 };
const ALPHA = 48;

async function makeJob() {
  const { init, default: encode } = await import('@jsquash/webp/encode.js');
  await init(wasm('webp/codec/enc/webp_enc_simd.wasm'));
  const { default: resize, initResize } = await import('@jsquash/resize');
  await initResize(wasm('resize/lib/resize/pkg/squoosh_resize_bg.wasm'));
  lockDown();
  const room = job.room;
  // Memory of WebAssembly is never given back while the thread lives.
  let resizeHeld = 0;
  let encodeHeld = 0;
  let { width: w, height: h } = job;
  let px = cut(new Uint8ClampedArray(job.pixels), w * h * 4);
  if (job.orientation > 1) ({ px, w, h } = turned(px, w, h, job.orientation));
  const alpha = hasAlpha(px);
  const encoding = (size, way) => (size / 4) * (alpha ? ALPHA : way.bytes);
  let way = FULL;
  let filesHeld = 0;
  const files = [];
  for (const { width, height } of job.sizes) {
    const next = width * height * 4;
    if (width !== w || height !== h) {
      const old = w * h * 4;
      const inside = Math.max(resizeHeld, old + w * height * 16 + next);
      const during = old + inside + next + encodeHeld + filesHeld;
      const after = next + inside + Math.max(encodeHeld, encoding(next, LEAN)) + filesHeld;
      // `resize` reads the whole buffer, so not when the picture is only the start of it.
      if (px.buffer.byteLength === old && Math.max(during, after) <= room) {
        if (alpha) multiply(px);
        const small = await resize(
          { data: px, width: w, height: h },
          { width, height, premultiply: false, linearRGB: false },
        );
        release(px);
        px = small.data;
        if (alpha) divide(px);
        resizeHeld = inside;
      } else {
        shrink(px, w, h, width, height, alpha);
        const both = px.buffer.byteLength + next + resizeHeld + encodeHeld + filesHeld;
        px = both <= room ? cut(px, next) : px.subarray(0, next);
      }
      w = width;
      h = height;
    }
    const held = px.buffer.byteLength + resizeHeld + filesHeld;
    // Once a file is too large for the full way, the smaller ones save the time as well.
    if (held + Math.max(encodeHeld, encoding(next, way)) > room) way = LEAN;
    // The encoder gets what the rest leaves: together they stay in the budget, whatever it packs.
    limit = job.wasmBytes - held;
    const file = await encode({ data: px, width, height }, { quality: 80, method: way.method });
    encodeHeld = grown;
    filesHeld += file.byteLength;
    files.push(file);
  }
  return files;
}

// ---------- the answer ----------

try {
  if (job.task === 'decode') {
    const pixels = await decodeJob();
    parentPort.postMessage({ pixels }, [pixels]);
  } else {
    const files = await makeJob();
    parentPort.postMessage({ files }, files);
  }
} catch {
  // What went wrong stays here: a message of a decoder may quote the file.
  parentPort.postMessage({ error: refused ? 'picture_memory' : 'picture_broken' });
}
