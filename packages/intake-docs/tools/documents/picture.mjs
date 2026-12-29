// The pictures of the made-up documents (groups `scan`, `photo` and `hand`). Chromium prints the
// pages undamaged, `pdfjs-dist` draws them, and they are laid on a picture as an office scanner or a
// telephone would take them: turned, in perspective, in uneven light, grey, pale, with noise. The box
// of a value comes from the undamaged print and goes through the same matrix as its page. Chance
// comes from the id of the document (or of the one it shares its data with), so the same data gives the same picture.
//
// `picture` in a data file; places on the picture are fractions of its width and height:
//
//   as         `jpeg`, `png`, `webp`; a document of the format `pdf` holds one JPEG a page instead
//   width, height, quality        pixels, and the quality of the JPEG or WebP
//   pages      where each page lies: { turn } in degrees, { at, width, turn, lean } for a page smaller
//              than the picture (`lean`: how much narrower its far edge is), or { corners } from the
//              top start round to the bottom start
//   ground     what lies under the pages: { colour, grain } (`grain`: the strength of its wood)
//   shade      the shadow a page throws on the ground, 0 to 1
//   light      { from, to, dark }: the light falls off from one point to the other
//   shadows    [{ corners, dark, soft }]: of a hand or a telephone, over the pages too
//   ink, paper the grey that black and white become: near each other is a low contrast
//   grey       without colour; `noise`, `specks`, `blur`: the strength of each
//   upsideDown the pages (from 1) of a scan that went in the wrong way round
//   exif       6: the pixels lie on their side and the turn mark says how to set them upright
//   layer      { page: lines }: text laid over a page of a scan, invisible
//   drawing    `landscape`: no page at all
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDF_ASSETS } from '../../src/assets.ts';
import { drawLandscape } from './landscape.mjs';
import { jpegsIn, toPicturePdf, withTurnMark } from './wrap.mjs';

/** An A4 page at 150 dots an inch. */
const A4 = { width: 1240, height: 1754 };
const PLAIN = {
  ground: { colour: [232, 232, 230], grain: 0 },
  shade: 0,
  ink: 0,
  paper: 255,
  noise: 0,
  specks: 0,
  blur: 0,
  quality: 60,
};

/** Numbers from 0 to 1, always the same for the same text (a xorshift of 32 bits). */
function chance(text) {
  let state = 1;
  for (const c of text) state = (Math.imul(state, 31) + c.charCodeAt(0)) | 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4_294_967_296;
  };
}

/** The matrix (rows of three) that takes the unit square to four corners, and back. */
function matrixTo([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const [dx1, dx2, dx3] = [x1 - x2, x3 - x2, x0 - x1 + x2 - x3];
  const [dy1, dy2, dy3] = [y1 - y2, y3 - y2, y0 - y1 + y2 - y3];
  const whole = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / whole;
  const h = (dx1 * dy3 - dx3 * dy1) / whole;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
}
const inverse = ([a, b, c, d, e, f, g, h, i]) => [
  e * i - f * h,
  c * h - b * i,
  b * f - c * e,
  f * g - d * i,
  a * i - c * g,
  c * d - a * f,
  d * h - e * g,
  b * g - a * h,
  a * e - b * d,
];
const through = ([a, b, c, d, e, f, g, h, i], x, y) => {
  const w = g * x + h * y + i;
  return [(a * x + b * y + c) / w, (d * x + e * y + f) / w];
};
const isInside = ([x, y]) => x >= 0 && x <= 1 && y >= 0 && y <= 1;

/** The corners of a page on the picture, in pixels. `tall`: the height of the page over its width. */
function cornersOf(page, tall, { width, height }) {
  if (page.corners) return page.corners.map(([x, y]) => [x * width, y * height]);
  const { at = [0.5, 0.5], turn = 0, lean = 0 } = page;
  const half = ((page.width ?? 1) * width) / 2;
  const angle = (turn * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const far = half * (1 - lean);
  const down = half * tall;
  return [
    [-far, -down],
    [far, -down],
    [half, down],
    [-half, down],
  ].map(([x, y]) => [at[0] * width + x * cos - y * sin, at[1] * height + x * sin + y * cos]);
}

const longest = (corners) =>
  Math.max(
    ...[0, 2].map((i) => Math.hypot(...[0, 1].map((k) => corners[i][k] - corners[i + 1][k]))),
  );

function trace(context, corners) {
  context.beginPath();
  for (const [x, y] of corners) context.lineTo(x, y);
  context.closePath();
}

const clamp = (n) => Math.max(0, Math.min(255, n));

/** Lays the pixels of a page on those of the picture. */
function lay(picture, sheet, matrix, corners) {
  const back = inverse(matrix);
  const [xs, ys] = [0, 1].map((k) => corners.map((corner) => corner[k]));
  const { width, height, data } = picture;
  const { width: wide, height: high, data: from } = sheet;
  const endX = Math.min(width - 1, Math.ceil(Math.max(...xs)));
  const endY = Math.min(height - 1, Math.ceil(Math.max(...ys)));
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= endY; y += 1) {
    for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= endX; x += 1) {
      const found = through(back, x + 0.5, y + 0.5);
      if (!isInside(found)) continue;
      const u = Math.min(Math.max(found[0] * wide - 0.5, 0), wide - 1.001);
      const v = Math.min(Math.max(found[1] * high - 0.5, 0), high - 1.001);
      const [u0, v0] = [Math.floor(u), Math.floor(v)];
      const [du, dv] = [u - u0, v - v0];
      const at = (v0 * wide + u0) * 4;
      const below = at + wide * 4;
      const to = (y * width + x) * 4;
      for (let k = 0; k < 3; k += 1) {
        const upper = from[at + k] * (1 - du) + from[at + 4 + k] * du;
        const lower = from[below + k] * (1 - du) + from[below + 4 + k] * du;
        data[to + k] = upper * (1 - dv) + lower * dv;
      }
    }
  }
}

function paintGround(context, { colour, grain }, next) {
  const { width, height } = context.canvas;
  const [wave, slow] = [next() * 9, next() * 9];
  const image = context.createImageData(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const bend = y + 14 * Math.sin(x / 230 + wave) + 6 * Math.sin(x / 71 + slow);
      const ring = Math.sin(bend / 7) * Math.sin(bend / 31 + wave) + 0.5 * Math.sin(bend / 2.7);
      const at = (y * width + x) * 4;
      for (let k = 0; k < 3; k += 1) image.data[at + k] = clamp(colour[k] * (1 + grain * ring));
      image.data[at + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
}

function throwLight(context, { light, shadows = [] }) {
  const { width, height } = context.canvas;
  const greyOf = (dark) => `rgb(${[1, 1, 1].map((n) => Math.round(255 * (n - dark))).join(' ')})`;
  context.save();
  context.globalCompositeOperation = 'multiply';
  if (light) {
    const [[x0, y0], [x1, y1]] = [light.from, light.to];
    const fall = context.createLinearGradient(x0 * width, y0 * height, x1 * width, y1 * height);
    fall.addColorStop(0, greyOf(0));
    fall.addColorStop(1, greyOf(light.dark));
    context.fillStyle = fall;
    context.fillRect(0, 0, width, height);
  }
  for (const { corners, dark, soft } of shadows) {
    context.filter = `blur(${soft}px)`;
    context.fillStyle = greyOf(dark);
    trace(
      context,
      corners.map(([x, y]) => [x * width, y * height]),
    );
    context.fill();
  }
  context.restore();
}

/** Ink and paper nearer to each other, colour taken out, specks and noise put in. */
function wear(context, { ink, paper, grey, noise, specks }, next) {
  const { width, height } = context.canvas;
  context.fillStyle = '#333';
  for (let i = 0; i < specks; i += 1) {
    const size = 0.6 + next() * 1.1;
    context.fillRect(next() * width, next() * height, size, size);
  }
  const image = context.getImageData(0, 0, width, height);
  const { data } = image;
  const span = (paper - ink) / 255;
  for (let at = 0; at < data.length; at += 4) {
    const shake = noise === 0 ? 0 : (next() + next() + next() - 1.5) * 2 * noise;
    const only = 0.299 * data[at] + 0.587 * data[at + 1] + 0.114 * data[at + 2];
    for (let k = 0; k < 3; k += 1) {
      data[at + k] = clamp(Math.round(ink + (grey ? only : data[at + k]) * span + shake));
    }
  }
  context.putImageData(image, 0, 0);
}

/** The picture turned by quarters, clockwise. */
function turned(canvas, quarters) {
  const isOnSide = quarters % 2 === 1;
  const out = createCanvas(
    isOnSide ? canvas.height : canvas.width,
    isOnSide ? canvas.width : canvas.height,
  );
  const context = out.getContext('2d');
  context.translate(out.width / 2, out.height / 2);
  context.rotate((quarters * Math.PI) / 2);
  context.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return out;
}

/** A page of the undamaged print, drawn `wide` pixels wide. */
async function draw(page, wide) {
  const viewport = page.getViewport({ scale: wide / page.getViewport({ scale: 1 }).width });
  const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
  await page.render({ canvas, viewport }).promise;
  return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
}

/** One picture with `pages` on it; gives its canvas and the matrix of each page. */
async function take(seed, pages, spec, size) {
  const next = chance(seed);
  const canvas = createCanvas(size.width, size.height);
  const context = canvas.getContext('2d');
  paintGround(context, spec.ground, next);
  const laid = pages.map(({ page, place }) => {
    const { width, height } = page.getViewport({ scale: 1 });
    const corners = cornersOf(place, height / width, size);
    return { page, corners, matrix: matrixTo(corners) };
  });
  for (const { corners } of spec.shade > 0 ? laid : []) {
    context.save();
    context.shadowColor = `rgb(0 0 0 / ${spec.shade})`;
    context.shadowBlur = size.width / 90;
    context.shadowOffsetX = size.width / 260;
    context.shadowOffsetY = size.width / 160;
    context.fillStyle = '#fff';
    trace(context, corners);
    context.fill();
    context.restore();
  }
  const image = context.getImageData(0, 0, size.width, size.height);
  for (const { page, corners, matrix } of laid) {
    lay(image, await draw(page, Math.ceil(longest(corners))), matrix, corners);
  }
  context.putImageData(image, 0, 0);
  throwLight(context, spec);
  return { canvas: finish(canvas, spec, next), matrices: laid.map(({ matrix }) => matrix) };
}

function finish(canvas, spec, next) {
  const out = createCanvas(canvas.width, canvas.height);
  const context = out.getContext('2d');
  // Under the softened picture lies the sharp one, or its edges would shine through.
  context.drawImage(canvas, 0, 0);
  if (spec.blur > 0) context.filter = `blur(${spec.blur}px)`;
  context.drawImage(canvas, 0, 0);
  context.filter = 'none';
  wear(context, spec, next);
  return out;
}

const round = (n) => Math.round(n * 10_000) / 10_000;

/** Where a box of an undamaged page stands on the upright picture: the box around its four corners. */
function moved(id, box, matrices, index, { width, height }) {
  const points = [
    [box.x0, box.y0],
    [box.x1, box.y0],
    [box.x1, box.y1],
    [box.x0, box.y1],
  ].map(([x, y]) => through(matrices[index], x, y));
  if (!points.every(([x, y]) => isInside([x / width, y / height]))) {
    throw new Error(`${id}: a value of page ${index + 1} leaves the picture`);
  }
  for (const later of matrices.slice(index + 1).map(inverse)) {
    if (points.some(([x, y]) => isInside(through(later, x, y)))) {
      throw new Error(`${id}: a value of page ${index + 1} lies under another page`);
    }
  }
  const [xs, ys] = [0, 1].map((k) => points.map((point) => point[k]));
  return {
    x0: round(Math.min(...xs) / width),
    y0: round(Math.min(...ys) / height),
    x1: round(Math.max(...xs) / width),
    y1: round(Math.max(...ys) / height),
  };
}

/** The upright pictures with three of their boxes drawn, for a person to look at. */
function marked(pictures, tables) {
  const all = tables.flatMap(({ places }) => places.flat().filter((place) => place !== null));
  return pictures.map((picture, i) => {
    const own = all.filter(({ page }) => page === i + 1);
    const canvas = createCanvas(picture.width, picture.height);
    const context = canvas.getContext('2d');
    context.drawImage(picture, 0, 0);
    context.strokeStyle = '#e00';
    context.lineWidth = 2;
    const three = [...new Set([0, Math.floor(own.length / 2), own.length - 1])];
    for (const { box } of own.length === 0 ? [] : three.map((n) => own[n])) {
      const { width, height } = canvas;
      context.strokeRect(
        box.x0 * width,
        box.y0 * height,
        (box.x1 - box.x0) * width,
        (box.y1 - box.y0) * height,
      );
    }
    return canvas.encodeSync('jpeg', 85);
  });
}

/**
 * The file of a document that is a picture, from its undamaged print (`null` for a drawing):
 * `bytes`; `tables`, the given ones with their places on the upright picture; `looks`, see `marked`.
 */
export async function toPicture(data, print, tables) {
  const spec = { ...PLAIN, ...data.picture };
  const isPdf = data.format === 'pdf';
  const size = { width: spec.width ?? A4.width, height: spec.height ?? A4.height };
  // A document that shares the data of another is the same picture in another file.
  const seed = data.same ?? data.id;
  const taken = [];
  if (spec.drawing) {
    const next = chance(seed);
    const canvas = createCanvas(size.width, size.height);
    drawLandscape(canvas.getContext('2d'), next);
    taken.push({ canvas: finish(canvas, spec, next), matrices: [] });
  } else {
    const task = getDocument({ ...PDF_ASSETS, data: new Uint8Array(print), verbosity: 0 });
    try {
      const document = await task.promise;
      if (document.numPages !== spec.pages.length) {
        throw new Error(
          `${data.id}: ${document.numPages} pages, ${spec.pages.length} places for them`,
        );
      }
      const pages = [];
      for (const [i, place] of spec.pages.entries()) {
        pages.push({ page: await document.getPage(i + 1), place });
      }
      for (const [i, group] of (isPdf ? pages.map((page) => [page]) : [pages]).entries()) {
        taken.push(await take(`${seed}/${i + 1}`, group, spec, size));
      }
    } finally {
      await task.destroy();
    }
  }
  const placeOf = (place) => {
    if (place === null) return null;
    const { page, box } = place;
    const { matrices } = taken[isPdf ? page - 1 : 0];
    const index = isPdf ? 0 : page - 1;
    return { page: isPdf ? page : 1, box: moved(data.id, box, matrices, index, size) };
  };
  const placed = tables.map(({ table, places }) => ({
    table,
    places: places.map((row) => row.map(placeOf)),
  }));
  const canvases = taken.map(({ canvas }) => canvas);
  return {
    bytes: isPdf ? scanFile(canvases, spec) : photoFile(canvases[0], spec),
    tables: placed,
    looks: marked(canvases, placed),
  };
}

function scanFile(canvases, spec) {
  const jpegs = canvases.map((canvas, i) =>
    (spec.upsideDown?.includes(i + 1) ? turned(canvas, 2) : canvas).encodeSync(
      'jpeg',
      spec.quality,
    ),
  );
  return toPicturePdf(jpegs, canvases[0], spec.layer);
}

function photoFile(canvas, spec) {
  if (spec.exif === 6) {
    return withTurnMark(turned(canvas, 3).encodeSync('jpeg', spec.quality), spec.exif);
  }
  return spec.as === 'png' ? canvas.encodeSync('png') : canvas.encodeSync(spec.as, spec.quality);
}

/** The pixels of a picture made small, so that a grain of noise more or less does not count. */
async function smallPixels(bytes) {
  const image = await loadImage(bytes);
  const [wide, high] = [image.width, image.height].map((n) => Math.round(n / 4));
  const canvas = createCanvas(wide, high);
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0, wide, high);
  return { wide, high, data: context.getImageData(0, 0, wide, high).data };
}

/** Whether two files show the same pictures: another version of a producer may write other bytes. */
export async function showsTheSame(data, one, other) {
  if (Buffer.compare(one, other) === 0) return true;
  const { layer, exif } = data.picture;
  const [ours, theirs] = [one, other].map((bytes) =>
    data.format === 'pdf' ? jpegsIn(bytes) : [bytes],
  );
  if (ours.length !== theirs.length) return false;
  if (data.format === 'pdf') {
    // Around the pictures the file must be what the script writes, the invisible text included.
    const { width, height } = await loadImage(theirs[0]);
    if (Buffer.compare(toPicturePdf(theirs, { width, height }, layer), other) !== 0) return false;
  } else if (exif && Buffer.compare(one.subarray(0, 38), other.subarray(0, 38)) !== 0) return false;
  for (const [i, bytes] of ours.entries()) {
    const [a, b] = [await smallPixels(bytes), await smallPixels(theirs[i])];
    if (a.wide !== b.wide || a.high !== b.high) return false;
    const apart = a.data.reduce((sum, value, k) => sum + Math.abs(value - b.data[k]), 0);
    if (apart / a.data.length > 2) return false;
  }
  return true;
}
