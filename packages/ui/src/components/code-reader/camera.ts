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

/** The time as the camera uses it. The two clocks differ in what they do not notice. */
export interface CameraTime {
  /** The clock on the wall: it goes on while a device sleeps, and it can be set to another time. */
  now(): number;
  /** Goes on evenly whatever the other is set to, but can stand still while a device sleeps. */
  steady(): number;
  /** Calls `act` once after `ms`; gives the function that takes it back. */
  after(ms: number, act: () => void): () => void;
}

export interface CameraOptions {
  video: HTMLVideoElement;
  /**
   * Opens the reader of the frames; a rejection means that no way of reading is left. `signal`
   * says that nobody wants it any more: the camera was let go, or another reader is opened.
   */
  openDetector(signal: AbortSignal): Promise<CodeDetector>;
  /** What one frame holds, with the time the frame was taken by the steady clock. It must not throw. */
  onCodes(codes: FoundCode[], at: number): void;
  /** A frame that held nothing. */
  onNothing?(at: number): void;
  /** The picture stood still for a while: frames from before and after confirm nothing together. */
  onBreak?(): void;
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
  /** Opens the reader anew, for other formats. The camera and its 60 s go on. */
  reopen(): void;
  /** Counts the 60 s anew. */
  extend(): void;
  /** Ends everything in this call. It may be called again. */
  letGo(): void;
}

/** The reader of the frames, also while it is being opened. */
interface Reader {
  detector?: CodeDetector;
  /** Aborted when nobody wants it any more. */
  over: AbortController;
}

interface Run {
  stream?: MediaStream;
  track?: MediaStreamTrack;
  /** What an older one answers is dropped; none when the run is over. */
  reader?: Reader;
  /** The number of the next frame. */
  attempt: number;
  /** How many frames in a row the browser refused. */
  refused: number;
  /** Whether the video has a picture that was not read yet; null: this browser does not say. */
  fresh: boolean | null;
  /** When the last frame was taken, by the steady clock. */
  takenAt: number;
  /** How often the picture stood still. */
  breaks: number;
  /** A wish for the light waits for its answer. */
  lightWaits: boolean;
  /** The end by either clock. */
  endsAt: { now: number; steady: number };
  dropLimit?: () => void;
  dropTick?: () => void;
  dropMuted?: () => void;
  /** Take the listeners off again. */
  undo: (() => void)[];
}

const LIMIT_MS = 60_000;
const FRAME_MS = 150;
// Chosen, not measured: a call or another program can take the picture away for so long.
const MUTED_MS = 2_000;
/** After so many refused frames in a row it is no longer a camera that is only starting. */
const MOST_REFUSED = 10;
/** `HAVE_CURRENT_DATA` of a video. */
const HAS_PICTURE = 2;
const OFF: CameraView = { state: 'off', ready: false, torch: null, canChange: false };

export const TIME: CameraTime = {
  now: () => Date.now(),
  steady: () => performance.now(),
  after(ms, act) {
    const timer = setTimeout(act, ms);
    return () => clearTimeout(timer);
  },
};

export function createCamera(options: CameraOptions): Camera {
  const { video, openDetector, onCodes, onNothing, onBreak, onView, time = TIME } = options;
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
    last.dropMuted?.();
    for (const undo of last.undo) undo();
    closeReader(last);
  }

  function closeReader(me: Run) {
    const last = me.reader;
    me.reader = undefined;
    last?.over.abort();
    last?.detector?.close();
  }

  /** The old one is closed first: there are never two. */
  function openReader(me: Run) {
    closeReader(me);
    const mine: Reader = { over: new AbortController() };
    me.reader = mine;
    openDetector(mine.over.signal).then(
      (detector) => {
        if (me.reader !== mine) {
          detector.close();
          return;
        }
        mine.detector = detector;
        tell({ ready: true });
      },
      () => {
        if (me.reader === mine) letGo('readerFailed');
      },
    );
  }

  function reopen() {
    if (!run) return;
    openReader(run);
    tell({ ready: false });
  }

  function letGo(state: CameraState = 'off') {
    if (!run) return;
    release();
    tell({ ...OFF, state });
  }

  const isHidden = () => page.visibilityState === 'hidden';

  /** The camera gives nothing any more. A hidden page is the better reason: it often is the cause. */
  function stopped() {
    letGo(isHidden() ? 'hidden' : 'stopped');
  }

  function listen(me: Run, target: EventTarget, type: string, act: () => void) {
    target.addEventListener(type, act);
    me.undo.push(() => target.removeEventListener(type, act));
  }

  function extend() {
    if (!run) return;
    run.dropLimit?.();
    run.endsAt = { now: time.now() + LIMIT_MS, steady: time.steady() + LIMIT_MS };
    run.dropLimit = time.after(LIMIT_MS, () => letGo('ended'));
  }

  /** Besides the timer, which is late on a device that slept. */
  const isOver = ({ endsAt }: Run) => time.now() >= endsAt.now || time.steady() >= endsAt.steady;

  function start(deviceId?: string) {
    release();
    chosen = deviceId;
    // It may have been hidden before anybody listened.
    if (isHidden()) {
      tell({ ...OFF, state: 'hidden' });
      return;
    }
    // Without https a browser has no `mediaDevices`, whatever its types say.
    const devices: MediaDevices | null | undefined =
      options.mediaDevices === undefined ? navigator.mediaDevices : options.mediaDevices;
    if (!devices) {
      tell({ ...OFF, state: 'noCamera' });
      return;
    }
    const me: Run = {
      attempt: 0,
      refused: 0,
      fresh: null,
      takenAt: Number.NEGATIVE_INFINITY,
      breaks: 0,
      lightWaits: false,
      endsAt: { now: 0, steady: 0 },
      undo: [],
    };
    run = me;
    listen(me, page, 'visibilitychange', () => {
      if (isHidden()) letGo('hidden');
    });
    listen(me, page.defaultView ?? window, 'pagehide', () => letGo('hidden'));
    extend();
    tell({ ...OFF, state: 'opening', canChange: cameras.length > 1 });

    openReader(me);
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
        if (run === me) letGo(problemOf(error, deviceId));
      });
  }

  async function show(me: Run, stream: MediaStream, devices: MediaDevices) {
    if (isHidden()) {
      letGo('hidden');
      return;
    }
    for (const track of stream.getTracks()) listen(me, track, 'ended', stopped);
    const track = stream.getVideoTracks()[0];
    if (!track || track.readyState === 'ended') {
      stopped();
      return;
    }
    me.track = track;
    listen(me, track, 'mute', () => holdOn(me));
    listen(me, track, 'unmute', () => {
      me.dropMuted?.();
      me.dropMuted = undefined;
    });
    if (track.muted) holdOn(me);
    video.srcObject = stream;
    watchPictures(me);
    try {
      await video.play();
    } catch {
      // Not by `problemOf`: a refused start of the picture is no refused camera. It is also refused
      // when `release` takes the picture away, and then the run is over.
      if (run === me) letGo('failed');
      return;
    }
    if (run !== me) return;
    // Once more: it may have ended while the picture was starting.
    if (hasEnded(track)) {
      stopped();
      return;
    }
    chosen = track.getSettings?.().deviceId ?? chosen;
    tell({ state: 'on', torch: hasTorch(track) ? isLit(track, false) : null });
    void look(me);
    void listCameras(me, devices);
    void watchPermission(me);
  }

  /** A muted track stands still without an end: the same picture would confirm itself. */
  function holdOn(me: Run) {
    me.breaks += 1;
    onBreak?.();
    me.dropMuted ??= time.after(MUTED_MS, stopped);
  }

  /** A stream can also stand still without a word, and `currentTime` runs on all the same. */
  function watchPictures(me: Run) {
    if (typeof video.requestVideoFrameCallback !== 'function') return;
    me.fresh = false;
    let asked = 0;
    const ask = () => {
      asked = video.requestVideoFrameCallback((_now, { presentationTime }) => {
        // A picture is told of a little after it is shown: this one may have been read already.
        if (!(presentationTime <= me.takenAt)) me.fresh = true;
        ask();
        // The first one comes a moment after `play()`: the loop does not wait a beat for it.
        if (me.reader?.detector && me.takenAt === Number.NEGATIVE_INFINITY && me.dropTick) {
          me.dropTick();
          void look(me);
        }
      });
    };
    ask();
    me.undo.push(() => video.cancelVideoFrameCallback(asked));
  }

  /** One frame after the other, never two at a time. */
  async function look(me: Run) {
    if (isOver(me)) {
      letGo('ended');
      return;
    }
    const at = time.steady();
    const { reader } = me;
    if (reader?.detector && hasNewPicture(me)) await readFrame(me, reader, reader.detector, at);
    if (run !== me) return;
    me.dropTick = time.after(Math.max(0, at + FRAME_MS - time.steady()), () => void look(me));
  }

  function hasNewPicture(me: Run) {
    const isThere = video.readyState >= HAS_PICTURE && video.videoWidth > 0;
    return isThere && !me.track?.muted && me.fresh !== false;
  }

  async function readFrame(me: Run, reader: Reader, detector: CodeDetector, at: number) {
    const { breaks, fresh } = me;
    let frame: ImageBitmap;
    try {
      // Before the picture is taken: one that comes from now on is a new one.
      if (fresh) me.fresh = false;
      me.takenAt = time.steady();
      const part = shownPart(video);
      frame = await (part ? createImageBitmap(video, ...part) : createImageBitmap(video));
    } catch {
      // The video's fault, not the reader's: the next beat tries again.
      if (run !== me) return;
      if (fresh) me.fresh = true;
      me.refused += 1;
      if (me.refused === MOST_REFUSED) letGo('failed');
      return;
    }
    if (me.reader !== reader || me.breaks !== breaks) {
      frame.close();
      return;
    }
    me.refused = 0;
    let codes: FoundCode[];
    try {
      codes = await detector.detect(frame, { kind: 'camera', attempt: me.attempt++ });
    } catch {
      frame.close();
      if (me.reader === reader) letGo('readerFailed');
      return;
    }
    if (me.reader !== reader) return;
    // The device may have slept while the frame was read: a code from before does not go on counting.
    if (isOver(me)) letGo('ended');
    else if (me.breaks !== breaks) return;
    else if (codes.length > 0) onCodes(codes, at);
    else onNothing?.(at);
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
    const track = me?.track;
    const before = view.torch;
    // One wish at a time: two answers could come in the other order.
    if (!me || !track || before === null || me.lightWaits) return;
    me.lightWaits = true;
    // `torch` is not in the types of TypeScript.
    const light = { advanced: [{ torch: on } as MediaTrackConstraintSet] };
    const answered = (wished: boolean) => {
      if (run !== me) return;
      me.lightWaits = false;
      tell({ torch: isLit(track, wished) });
    };
    // A wish that cannot be met is not always refused: the browser may pass over it.
    new Promise<void>((answer) => answer(track.applyConstraints(light))).then(
      () => answered(on),
      () => answered(before),
    );
  }

  return { start: () => start(), change, setTorch, reopen, extend, letGo: () => letGo() };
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

/** As a function: TypeScript takes what it saw before a wait for what is true after it. */
const hasEnded = (track: MediaStreamTrack) => track.readyState === 'ended';

/** Whether the camera has a light. Some browsers name each value it can have. */
function hasTorch(track: MediaStreamTrack): boolean {
  const able = track.getCapabilities?.() as { torch?: unknown } | undefined;
  return able?.torch === true || (Array.isArray(able?.torch) && able.torch.includes(true));
}

/** Whether the light is on, as the camera says; `otherwise` where it does not say. */
function isLit(track: MediaStreamTrack, otherwise: boolean): boolean {
  const { torch } = (track.getSettings?.() ?? {}) as { torch?: unknown };
  return typeof torch === 'boolean' ? torch : otherwise;
}

/**
 * The part of the picture that is seen: `object-fit: cover` cuts off what does not fit, and a code
 * nobody sees must not be read. Null when the video has no size on the page.
 */
function shownPart(video: HTMLVideoElement): [number, number, number, number] | null {
  const { videoWidth, videoHeight, clientWidth, clientHeight } = video;
  if (clientWidth === 0 || clientHeight === 0) return null;
  const scale = Math.max(clientWidth / videoWidth, clientHeight / videoHeight);
  const width = Math.min(videoWidth, Math.max(1, Math.round(clientWidth / scale)));
  const height = Math.min(videoHeight, Math.max(1, Math.round(clientHeight / scale)));
  const start = Math.floor((videoWidth - width) / 2);
  return [start, Math.floor((videoHeight - height) / 2), width, height];
}

/**
 * Only the name of the error is looked at; its message goes nowhere. A chosen camera that is gone
 * is no device without cameras: turning on again asks for any.
 */
function problemOf(error: unknown, deviceId?: string): CameraProblem {
  switch ((error as { name?: unknown } | null)?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'notAllowed';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return deviceId ? 'stopped' : 'noCamera';
    case 'NotReadableError':
      return 'busy';
    default:
      return 'failed';
  }
}
