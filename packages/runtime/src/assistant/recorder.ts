// Records what a person says (track TAS3, autobuild/SPEC.md Q46.78): at most two minutes, without
// any look. Plain browser code, loaded only when it is used (`loadRecorder`).
//
// The microphone is free the moment a recording ends, however it ends: `letGo` stops the tracks in
// the same call, before the last of the sound is awaited.

/**
 * `unsupported`: this browser cannot record. `denied`: the person or the page's policy said no.
 * `no_microphone`: there is none. `busy`: a recording runs, or its question is still open.
 * `empty`: nothing was recorded, or it was dropped. `failed`: anything else.
 */
export type RecorderErrorCode =
  | 'unsupported'
  | 'denied'
  | 'no_microphone'
  | 'busy'
  | 'empty'
  | 'failed';

/** Why there is no sound: the code and nothing else. */
export class RecorderError extends Error {
  readonly code: RecorderErrorCode;

  constructor(code: RecorderErrorCode) {
    super(`recorder: ${code}`);
    this.name = 'RecorderError';
    this.code = code;
  }
}

export interface Recorded {
  bytes: Uint8Array;
  /** The recorder's own type without its parameters, such as `audio/webm`. */
  contentType: string;
  /** How long it ran, by the clock. */
  seconds: number;
}

export interface Recording {
  /** Ends the recording. Called again, or after it ended by itself, it gives the same sound. */
  stop(): Promise<Recorded>;
  /** Ends the recording and drops the sound. */
  cancel(): void;
  /** The sound, however the recording ended; null when it was dropped (`cancel`, page left). */
  ended: Promise<Recorded | null>;
}

const MAX_MS = 120_000;
/** Below the server's limit of 1,500,000, for a browser that ignores the bit rate. */
const MAX_BYTES = 1_400_000;
const BITS_PER_SECOND = 32_000;
const PART_MS = 1_000;
/** How long an ended recorder may take to hand over its last part. */
const LAST_PART_MS = 5_000;
const TYPES = ['audio/webm;codecs=opus', 'audio/mp4'];

/** The recording that runs or whose question is open; there is one microphone. */
let current: symbol | undefined;

/** Asks for the microphone and records. It rejects with a `RecorderError`. */
export async function startRecording(): Promise<Recording> {
  const type =
    typeof MediaRecorder === 'undefined'
      ? undefined
      : TYPES.find((t) => MediaRecorder.isTypeSupported(t));
  // Without https a browser has no `mediaDevices`, whatever its types say.
  const devices: MediaDevices | undefined = navigator.mediaDevices;
  if (!type || !devices) throw new RecorderError('unsupported');
  if (current) throw new RecorderError('busy');

  const me = Symbol('recording');
  current = me;
  const free = () => {
    if (current === me) current = undefined;
  };

  return new Promise((resolve, reject) => {
    let left = false;
    const refuse = (code: RecorderErrorCode) => {
      window.removeEventListener('pagehide', leave);
      free();
      reject(new RecorderError(code));
    };
    // The browser may still answer the question of a page that was left.
    const leave = () => {
      left = true;
      refuse('failed');
    };
    window.addEventListener('pagehide', leave);

    // Inside a promise: a browser (or an extension in its place) that throws at once is a refusal
    // like any other, and the next start is free.
    new Promise<MediaStream>((answer) => answer(devices.getUserMedia({ audio: true }))).then(
      (stream) => {
        try {
          if (left) throw new RecorderError('failed');
          const recording = record(stream, type, free);
          window.removeEventListener('pagehide', leave);
          resolve(recording);
        } catch {
          stopTracks(stream);
          refuse('failed');
        }
      },
      (error: unknown) => refuse(codeOf(error)),
    );
  });
}

/** Records `stream` until something ends it. When it throws, the caller stops the tracks. */
function record(stream: MediaStream, type: string, free: () => void): Recording {
  if (!stream.active) throw new RecorderError('failed');
  const recorder = new MediaRecorder(stream, {
    mimeType: type,
    audioBitsPerSecond: BITS_PER_SECOND,
  });
  recorder.start(PART_MS);

  const startedAt = performance.now();
  const parts: Blob[] = [];
  let size = 0;
  let seconds = 0;
  let live = true;
  let dropped = false;
  let lastPart: ReturnType<typeof setTimeout> | undefined;
  let settle: (outcome: null | Promise<Recorded | null>) => void = () => {};
  const ended = new Promise<Recorded | null>((resolve) => {
    settle = resolve;
  });
  // Nobody has to listen to `ended`: a failure is no unhandled one then.
  ended.catch(() => {});

  /** Frees the microphone and lets go of the page; the recorder may still hand over its last part. */
  const letGo = () => {
    if (!live) return;
    live = false;
    seconds = (performance.now() - startedAt) / 1000;
    clearTimeout(limit);
    window.removeEventListener('pagehide', drop);
    for (const track of stream.getTracks()) track.removeEventListener('ended', end);
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } catch {
      // It had stopped by itself; the tracks are what counts.
    } finally {
      stopTracks(stream);
      free();
    }
  };

  /** Ends the recording; its sound comes with the recorder's `stop` event. */
  const end = () => {
    if (!live) return;
    lastPart = setTimeout(fail, LAST_PART_MS);
    letGo();
  };

  /** The first outcome stays. */
  const finish = (outcome: null | Promise<Recorded | null>) => {
    recorder.ondataavailable = null;
    recorder.onstop = null;
    recorder.onerror = null;
    letGo();
    clearTimeout(lastPart);
    parts.length = 0;
    // An outcome that comes after the first is nobody's: a refusal in it must not go unhandled.
    outcome?.catch(() => {});
    settle(outcome);
  };
  const fail = () => finish(Promise.reject(new RecorderError('failed')));
  const drop = () => {
    dropped = true;
    finish(null);
  };

  const collect = async (): Promise<Recorded | null> => {
    const sound = new Blob(parts);
    const contentType = (recorder.mimeType || type).split(';', 1)[0]?.trim() ?? '';
    const buffer = await sound.arrayBuffer().catch(() => undefined);
    if (dropped) return null;
    if (!buffer) throw new RecorderError('failed');
    if (buffer.byteLength === 0) throw new RecorderError('empty');
    return { bytes: new Uint8Array(buffer), contentType, seconds };
  };

  recorder.ondataavailable = ({ data }) => {
    parts.push(data);
    size += data.size;
    // The timer of a page in the background, or of a device that slept, can be late.
    if (size >= MAX_BYTES || performance.now() - startedAt >= MAX_MS) end();
  };
  recorder.onstop = () => {
    letGo();
    finish(collect());
  };
  recorder.onerror = fail;
  const limit = setTimeout(end, MAX_MS);
  window.addEventListener('pagehide', drop);
  for (const track of stream.getTracks()) track.addEventListener('ended', end);

  return {
    async stop() {
      end();
      const recorded = await ended;
      if (!recorded) throw new RecorderError('empty');
      return recorded;
    },
    cancel: drop,
    ended,
  };
}

function stopTracks(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop();
}

function codeOf(error: unknown): RecorderErrorCode {
  switch ((error as { name?: unknown } | null)?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'denied';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'no_microphone';
    default:
      return 'failed';
  }
}
