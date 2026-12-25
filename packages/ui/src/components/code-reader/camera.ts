// The camera of the code reader, without React: opens it, looks at its picture and lets go of it.
//
// The camera is off the moment it is no longer needed: `release` stops every track in the same
// call, before anything is awaited. Each start is a `Run`; what answers after its run is over
// (the browser's question, a frame, a reader) is let go too and changes nothing.
import type { CodeDetector, FoundCode } from './types.ts';

export type CameraProblem = 'notAllowed' | 'noCamera' | 'busy' | 'stopped' | 'failed';

/** `ended`: after 60 s. `hidden`: the page was. `readerFailed`: no way of reading is left. */
export type CameraState =
  | 'off'
  | 'opening'
  | 'on'
  | CameraProblem
  | 'ended'
  | 'hidden'
  | 'readerFailed';

export interface CameraView {
  state: CameraState;
  /** The reader is there; false while it is still being opened. */
  ready: boolean;
  /** Whether the light is on; null: this camera has none. */
  torch: boolean | null;
  /** There is another camera. */
  canChange: boolean;
}

/** The time as the camera uses it. */
export interface CameraTime {
  now(): number;
  /** Calls `act` once after `ms`; gives the function that takes it back. */
  after(ms: number, act: () => void): () => void;
}

export interface CameraOptions {
  video: HTMLVideoElement;
  /** Opens the reader of the frames; a rejection means that no way of reading is left. */
  openDetector(): Promise<CodeDetector>;
  /** What one frame holds, with the time the frame was taken. It must not throw. */
  onCodes(codes: FoundCode[], at: number): void;
  onView(view: CameraView): void;
  time?: CameraTime;
  /** null: a browser without cameras. Default: the browser's own. */
  mediaDevices?: MediaDevices | null;
  document?: Document;
}

export interface Camera {
  /** Opens the camera; one that is open is let go first. */
  start(): void;
  /** Goes on to the next camera. */
  change(): void;
  setTorch(on: boolean): void;
  /** Counts the 60 s anew. */
  extend(): void;
  /** Ends everything in this call. It may be called again. */
  letGo(): void;
}

interface Run {
  stream?: MediaStream;
  detector?: CodeDetector;
  /** The number of the next frame. */
  attempt: number;
  endsAt: number;
  dropLimit?: () => void;
  dropTick?: () => void;
  /** Take the listeners off again. */
  undo: (() => void)[];
}

const LIMIT_MS = 60_000;
const FRAME_MS = 150;
const OFF: CameraView = { state: 'off', ready: false, torch: null, canChange: false };

// `Date.now`, not `performance.now`: the latter can stand still while a device sleeps.
const TIME: CameraTime = {
  now: () => Date.now(),
  after(ms, act) {
    const timer = setTimeout(act, ms);
    return () => clearTimeout(timer);
  },
};

export function createCamera(options: CameraOptions): Camera {
  const { video, openDetector, onCodes, onView, time = TIME } = options;
  const page = options.document ?? document;
  let run: Run | null = null;
  let view = OFF;
  /** The cameras of this device and the one in use; known only after the permission. */
  let cameras: string[] = [];
  let chosen: string | undefined;

  function tell(change: Partial<CameraView>) {
    view = { ...view, ...change };
    onView(view);
  }

  /** Ends the run without a word. The tracks come first: nothing after them can keep them on. */
  function release() {
    const last = run;
    if (!last) return;
    run = null;
    if (last.stream) stopTracks(last.stream);
    video.srcObject = null;
    last.dropLimit?.();
    last.dropTick?.();
    for (const undo of last.undo) undo();
    last.detector?.close();
  }

  function letGo(state: CameraState = 'off') {
    if (!run) return;
    release();
    tell({ ...OFF, state });
  }

  function listen(me: Run, target: EventTarget, type: string, act: () => void) {
    target.addEventListener(type, act);
    me.undo.push(() => target.removeEventListener(type, act));
  }

  function extend() {
    if (!run) return;
    run.dropLimit?.();
    run.endsAt = time.now() + LIMIT_MS;
    run.dropLimit = time.after(LIMIT_MS, () => letGo('ended'));
  }

  function start(deviceId?: string) {
    release();
    chosen = deviceId;
    // Without https a browser has no `mediaDevices`, whatever its types say.
    const devices: MediaDevices | null | undefined =
      options.mediaDevices === undefined ? navigator.mediaDevices : options.mediaDevices;
    if (!devices) {
      tell({ ...OFF, state: 'noCamera' });
      return;
    }
    const me: Run = { attempt: 0, endsAt: 0, undo: [] };
    run = me;
    listen(me, page, 'visibilitychange', () => {
      if (page.visibilityState === 'hidden') letGo('hidden');
    });
    listen(me, page.defaultView ?? window, 'pagehide', () => letGo('hidden'));
    extend();
    tell({ ...OFF, state: 'opening', canChange: cameras.length > 1 });

    openDetector().then(
      (detector) => {
        if (run !== me) {
          detector.close();
          return;
        }
        me.detector = detector;
        tell({ ready: true });
      },
      () => {
        if (run === me) letGo('readerFailed');
      },
    );
    // Inside a promise: a browser that throws at once is a refusal like any other.
    new Promise<MediaStream>((answer) => answer(devices.getUserMedia(wanted(deviceId))))
      .then((stream) => {
        if (run !== me) {
          stopTracks(stream);
          return;
        }
        me.stream = stream;
        return show(me, stream, devices);
      })
      .catch((error: unknown) => {
        if (run === me) letGo(problemOf(error));
      });
  }

  async function show(me: Run, stream: MediaStream, devices: MediaDevices) {
    for (const track of stream.getTracks()) listen(me, track, 'ended', () => letGo('stopped'));
    const track = stream.getVideoTracks()[0];
    if (!track || track.readyState === 'ended') {
      letGo('stopped');
      return;
    }
    video.srcObject = stream;
    try {
      await video.play();
    } catch {
      // Not by `problemOf`: a refused start of the picture is no refused camera.
      if (run === me) letGo('failed');
      return;
    }
    if (run !== me) return;
    chosen = track.getSettings?.().deviceId ?? chosen;
    tell({ state: 'on', torch: hasTorch(track) ? false : null });
    void look(me);
    void listCameras(me, devices);
    void watchPermission(me);
  }

  /** One frame after the other, never two at a time. */
  async function look(me: Run) {
    const at = time.now();
    // Besides the timer, which is late on a device that slept.
    if (at >= me.endsAt) {
      letGo('ended');
      return;
    }
    if (me.detector) await readFrame(me, me.detector, at);
    if (run !== me) return;
    me.dropTick = time.after(Math.max(0, at + FRAME_MS - time.now()), () => void look(me));
  }

  async function readFrame(me: Run, detector: CodeDetector, at: number) {
    let frame: ImageBitmap;
    try {
      frame = await createImageBitmap(video);
    } catch {
      // The camera has given no picture yet.
      return;
    }
    if (run !== me) {
      frame.close();
      return;
    }
    let codes: FoundCode[];
    try {
      codes = await detector.detect(frame, { kind: 'camera', attempt: me.attempt++ });
    } catch {
      frame.close();
      if (run === me) letGo('readerFailed');
      return;
    }
    if (run !== me) return;
    // The device may have slept while the frame was read: a code from before does not go on counting.
    if (time.now() >= me.endsAt) letGo('ended');
    else if (codes.length > 0) onCodes(codes, at);
  }

  async function listCameras(me: Run, devices: MediaDevices) {
    try {
      const all = await devices.enumerateDevices();
      if (run !== me) return;
      cameras = all.filter((one) => one.kind === 'videoinput').map((one) => one.deviceId);
      tell({ canChange: cameras.length > 1 });
    } catch {
      // No list: no other camera to go on to.
    }
  }

  /** An extra: `ended` of the track is what counts, and not every browser knows this question. */
  async function watchPermission(me: Run) {
    try {
      const permission = await navigator.permissions.query({ name: 'camera' });
      if (run !== me) return;
      listen(me, permission, 'change', () => {
        if (permission.state === 'denied') letGo('stopped');
      });
    } catch {
      // Not there.
    }
  }

  function change() {
    if (!run || cameras.length < 2) return;
    start(cameras[(cameras.indexOf(chosen ?? '') + 1) % cameras.length]);
  }

  function setTorch(on: boolean) {
    const me = run;
    const track = me?.stream?.getVideoTracks()[0];
    if (!track || view.torch === null) return;
    // `torch` is not in the types of TypeScript.
    const light = { advanced: [{ torch: on } as MediaTrackConstraintSet] };
    new Promise<void>((answer) => answer(track.applyConstraints(light))).then(
      () => {
        if (run === me) tell({ torch: on });
      },
      () => {
        // Refused: the light and its button stay as they were.
      },
    );
  }

  return { start: () => start(), change, setTorch, extend, letGo: () => letGo() };
}

/** Never the sound. The camera at the back, or the one that was chosen. */
function wanted(deviceId?: string): MediaStreamConstraints {
  const which = deviceId
    ? { deviceId: { exact: deviceId } }
    : { facingMode: { ideal: 'environment' } };
  return { video: { ...which, width: { ideal: 1280 } }, audio: false };
}

function stopTracks(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop();
}

function hasTorch(track: MediaStreamTrack): boolean {
  const able = track.getCapabilities?.() as { torch?: unknown } | undefined;
  return able?.torch === true;
}

/** Only the name of the error is looked at; its message goes nowhere. */
function problemOf(error: unknown): CameraProblem {
  switch ((error as { name?: unknown } | null)?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'notAllowed';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'noCamera';
    case 'NotReadableError':
      return 'busy';
    default:
      return 'failed';
  }
}
