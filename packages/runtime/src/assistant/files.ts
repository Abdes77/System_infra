// Files handed to the assistant, made ready and sent from the browser (TAS9;
// docs/design/part-46.md D13). No screen here: TAS7 builds the form on it. Loaded only when used
// (`loadAssistantFiles` in ../index.ts).
//
// A picture is drawn again on a canvas, upright and at most 2,048 long, and saved as JPEG: the
// turn mark, the place, the device and the thumbnail of the photo do not travel. Text that is not
// UTF-8 (Swedish Excel writes Windows-1252 or UTF-16) is written again as UTF-8, because the
// upload check takes only UTF-8. Every other file goes as it is.
import type { TenantContract } from '@erp/api-contract';
import type { ContractRouterClient } from '@orpc/contract';

type Client = ContractRouterClient<TenantContract>;

/** The procedures sending a file needs. */
export interface AssistantFilesClient {
  files: Pick<Client['files'], 'uploadStart' | 'uploadComplete'>;
  assistantFiles: Pick<Client['assistantFiles'], 'add'>;
}

export interface PreparedFile {
  blob: Blob;
  name: string;
  contentType: string;
  /** Hex SHA-256 of the bytes of `blob`. */
  sha256: string;
}

/** A file this browser cannot make ready; `assistantFiles.error.<code>` is its text. */
export class FileNotPreparedError extends Error {
  readonly code: 'picture_not_openable' | 'file_size';
  constructor(code: FileNotPreparedError['code']) {
    super(code);
    this.name = 'FileNotPreparedError';
    this.code = code;
  }
}

/** The server's limit of one upload (`files.uploadStart`). */
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_SIDE = 2048;
const JPEG_QUALITY = 0.85;
/** A long picture name is cut here, so that it stays one `files.uploadStart` takes. */
const MAX_STEM = 200;

const PICTURE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif']);
const TEXT_TYPES: Readonly<Record<string, string>> = {
  csv: 'text/csv',
  txt: 'text/plain',
  text: 'text/plain',
  log: 'text/plain',
  md: 'text/plain',
};

const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
};

const checkSize = (size: number, max: number): void => {
  if (size < 1 || size > max) throw new FileNotPreparedError('file_size');
};

const stemOf = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? name : name.slice(0, dot);
};

/**
 * The server drops dots, spaces, control characters and folders from a name; a stem made of those
 * only would leave a name without an extension, which `files.uploadStart` refuses.
 */
const staysAName = (stem: string): boolean =>
  /[\p{L}\p{N}\p{S}]/u.test(stem.split(/[/\\]/).pop() ?? '');

/** `IMG_1.HEIC` to `IMG_1.jpg`; `picture.jpg` when the name has nothing else to keep. */
function jpegName(name: string): string {
  const stem = Array.from(stemOf(name)).slice(0, MAX_STEM).join('');
  return staysAName(stem) ? `${stem}.jpg` : 'picture.jpg';
}

/** The picture drawn upright on white, at most `MAX_SIDE` long and never larger, as JPEG. */
async function redrawn(file: File): Promise<Blob> {
  let bitmap: ImageBitmap | undefined;
  let canvas: HTMLCanvasElement | undefined;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new FileNotPreparedError('picture_not_openable');
    context.fillStyle = 'white';
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);
    const target = canvas;
    const blob = await new Promise<Blob | null>((resolve) =>
      target.toBlob(resolve, 'image/jpeg', JPEG_QUALITY),
    );
    if (!blob) throw new FileNotPreparedError('picture_not_openable');
    return blob;
  } catch {
    throw new FileNotPreparedError('picture_not_openable');
  } finally {
    bitmap?.close();
    // An empty canvas gives its memory back at once.
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

/**
 * The bytes of a text file as UTF-8: unchanged when they are UTF-8, else read as UTF-16 by the
 * byte order mark, else as Windows-1252. Bytes that are neither (a NUL, no mark) stay as they
 * are, and the upload check refuses them.
 */
function asUtf8(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return bytes;
  } catch {
    // Not UTF-8.
  }
  let encoding: string;
  if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'utf-16le';
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'utf-16be';
  else if (!bytes.includes(0)) encoding = 'windows-1252';
  else return bytes;
  return new TextEncoder().encode(new TextDecoder(encoding).decode(bytes));
}

async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The file as it will be uploaded; `FileNotPreparedError` when it cannot be. */
export async function prepareFile(file: File): Promise<PreparedFile> {
  const extension = extensionOf(file.name);
  const picture = file.type ? file.type.startsWith('image/') : PICTURE_EXTENSIONS.has(extension);
  // Before a byte is read: hashing needs the whole file in memory. A large picture gets smaller.
  checkSize(file.size, picture ? Number.POSITIVE_INFINITY : MAX_BYTES);

  let blob: Blob = file;
  let name = file.name;
  let contentType = file.type;
  const textType = Object.hasOwn(TEXT_TYPES, extension) ? TEXT_TYPES[extension] : undefined;
  if (picture) {
    blob = await redrawn(file);
    name = jpegName(file.name);
    contentType = 'image/jpeg';
  } else if (textType) {
    contentType = textType;
    // `.csv` alone becomes `text.csv`.
    if (!staysAName(stemOf(file.name))) name = `text.${extension}`;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const utf8 = asUtf8(bytes);
    if (utf8 !== bytes) blob = new Blob([utf8], { type: textType });
  }
  checkSize(blob.size, MAX_BYTES);
  return { blob, name, contentType, sha256: await sha256Hex(blob) };
}

/**
 * Makes the file ready, uploads it and hands it to the assistant. A step that fails stops the
 * rest and throws its own error.
 */
export async function sendFile(
  client: AssistantFilesClient,
  file: File,
): Promise<{ fileId: string; state: string; kind: string; code?: string }> {
  const { blob, name, contentType, sha256 } = await prepareFile(file);
  const { fileId, upload } = await client.files.uploadStart({
    name,
    size: blob.size,
    contentType,
    sha256,
  });
  const response = await fetch(upload.url, {
    method: upload.method,
    headers: upload.headers,
    body: blob,
  });
  // The link is a key to the upload: it stays out of the message.
  if (!response.ok) throw new Error(`The upload was refused (${response.status})`);
  await client.files.uploadComplete({ fileId });
  const status = await client.assistantFiles.add({ fileId });
  return { fileId, ...status };
}
