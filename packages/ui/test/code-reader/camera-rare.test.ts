// The rare cases of the camera and of the loop that reads its frames. The number before a name is
// the one of the case in the table of TIP10S09; each test is red without its guard.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Camera,
  type CameraOptions,
  type CameraView,
  createCamera,
} from '../../src/components/code-reader/camera.ts';
import { openDetector } from '../../src/components/code-reader/open-detector.ts';
import type { FoundCode } from '../../src/components/code-reader/types.ts';
import {
  Counted,
  expectNothingLeft,
  PretendDetector,
  PretendDevices,
  type PretendFrames,
  PretendPage,
  PretendStream,
  PretendTime,
  PretendTrack,
  PretendVideo,
  pretendFrames,
  settle,
  watch,
  watchConsole,
} from './pretend-camera.ts';

const CODE: FoundCode = { text: 'SN-1', format: 'qr' };
const HOUR = 3_600_000;

let time: PretendTime;
let devices: PretendDevices;
let page: PretendPage;
let video: PretendVideo;
let frames: PretendFrames;
let detector: PretendDetector;
let views: CameraView[];
let onCodes: ReturnType<typeof vi.fn<CameraOptions['onCodes']>>;
let onBreak: ReturnType<typeof vi.fn<() => void>>;
let camera: Camera;
/** Every track a stream was given with. */
let given: PretendTrack[];

beforeEach(() => {
  watch();
  watchConsole();
  time = new PretendTime();
  devices = new PretendDevices();
  page = new PretendPage();
  video = new PretendVideo();
  frames = pretendFrames();
  detector = new PretendDetector();
  views = [];
  given = [];
  onCodes = vi.fn();
  onBreak = vi.fn();
  const permission = Object.assign(new Counted(), { state: 'granted' });
  vi.spyOn(navigator.permissions, 'query').mockImplementation(
    async () => permission as unknown as PermissionStatus,
  );
  make();
});

afterEach(async () => {
  camera.letGo();
  await settle();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  expect(JSON.stringify(views)).not.toContain('SECRET');
  await expectNothingLeft();
});

function make(more: Partial<CameraOptions> = {}) {
  camera = createCamera({
    video: video as unknown as HTMLVideoElement,
    openDetector: async () => detector,
    onCodes,
    onBreak,
    onView: (view) => views.push(view),
    time,
    mediaDevices: devices.real(),
    document: page as unknown as Document,
    ...more,
  });
}

/** Answers the question `at`, else the last one, with a new track. */
async function answer(deviceId = 'back', at = devices.questions.length - 1) {
  const track = new PretendTrack(deviceId);
  return answerWith(track, at);
}
async function answerWith(track: PretendTrack, at = devices.questions.length - 1) {
  given.push(track);
  devices.questions[at]?.answer(new PretendStream(track));
  await settle();
  return track;
}
async function open(track = new PretendTrack('back')) {
  camera.start();
  await answerWith(track);
  expect(state()).toBe('on');
  return track;
}
const state = () => views.at(-1)?.state;
const live = () => given.filter((one) => one.readyState === 'live').map((one) => one.deviceId);
const shown = () => (video.srcObject as PretendStream | null)?.tracks[0]?.deviceId ?? null;

describe('the camera, its ends', () => {
  it.each<[string, string, () => unknown]>([
    ['letting go', 'off', () => camera.letGo()],
    ['hiding the page', 'hidden', () => page.hide()],
    ['leaving the page', 'hidden', () => page.defaultView.say('pagehide')],
    ['an end of a track', 'stopped', () => given[0]?.end()],
    [
      'the timer of 60 s',
      'ended',
      () => {
        for (const one of [...time.timers]) if (one.at - time.clock > 50_000) one.act();
      },
    ],
  ])('1: %s stops every track of the stream in the same turn', async (_way, after, end) => {
    camera.start();
    given = [new PretendTrack('one'), new PretendTrack('two')];
    devices.last.answer(new PretendStream(...given));
    await settle();
    end();
    expect(live()).toEqual([]);
    expect(video.srcObject).toBeNull();
    expect(state()).toBe(after);
  });

  it('2: a refusal of the first start while the second runs changes nothing', async () => {
    camera.start();
    camera.start();
    const told = views.length;
    devices.questions[0]?.refuse('NotAllowedError');
    await settle();
    expect(views.slice(told).map((one) => one.state)).not.toContain('notAllowed');
    expect(state()).toBe('opening');
    await answer('second');
    expect([state(), shown()]).toEqual(['on', 'second']);
    // And one that comes when the second is on already.
    camera.start();
    camera.start();
    await answer('fourth');
    devices.questions[2]?.refuse('NotReadableError');
    await settle();
    expect([state(), shown()]).toEqual(['on', 'fourth']);
  });

  it('2: the 60 s run from the press, not from the answer', async () => {
    camera.start();
    await time.pass(40_000);
    await answer();
    await time.pass(19_999);
    expect(state()).toBe('on');
    await time.pass(1);
    expect([state(), live()]).toEqual(['ended', []]);
  });

  it.each([
    ['1, 2', [0, 1]],
    ['2, 1', [1, 0]],
  ])(
    '3: open, close, open, answers %s: only the second lives, from attempt 0',
    async (_, order) => {
      detector.next.push([], [], []);
      await open(new PretendTrack('before'));
      await time.pass(300);
      expect(detector.options.at(-1)).toEqual({ kind: 'camera', attempt: 2 });
      camera.letGo();

      camera.start();
      camera.letGo();
      detector = new PretendDetector();
      camera.start();
      for (const which of order) await answer(`stream ${which + 1}`, which + 1);
      expect(live()).toEqual(['stream 2']);
      expect(given.map((one) => [one.deviceId, one.stops]).sort()).toEqual([
        ['before', 1],
        ['stream 1', 1],
        ['stream 2', 0],
      ]);
      expect([state(), shown()]).toEqual(['on', 'stream 2']);
      expect(detector.options).toEqual([{ kind: 'camera', attempt: 0 }]);
    },
  );

  it('4: three changes, answered in reverse order: the third lives, never two at once', async () => {
    devices.names = ['back', 'front', 'wide', 'far'];
    await open();
    for (let press = 0; press < 3; press += 1) camera.change();
    expect(live()).toEqual([]);
    for (const [at, name, lives] of [
      [3, 'far', ['far']],
      [2, 'wide', ['far']],
      [1, 'front', ['far']],
    ] as const) {
      await answer(name, at);
      expect(live()).toEqual(lives);
    }
    expect([state(), shown()]).toEqual(['on', 'far']);
  });

  it('5: a picture that we take away refuses its `play()`: that is no failure', async () => {
    devices.names = ['back', 'front'];
    await open();
    camera.change();
    video.held = true;
    await answer('front');
    expect(state()).toBe('opening');
    // Once more, while the picture of the front one is starting.
    video.held = false;
    camera.change();
    const told = views.length;
    await settle();
    await answer('back');
    expect([state(), shown()]).toEqual(['on', 'back']);
    expect(views.slice(told).map((one) => one.state)).not.toContain('failed');

    for (const [after, end] of [
      ['hidden', () => page.defaultView.say('pagehide')],
      ['off', () => camera.letGo()],
    ] as const) {
      video.held = true;
      camera.start();
      await answer();
      end();
      await settle();
      expect(state()).toBe(after);
    }
  });

  it('7: a page that is hidden already: the camera is not asked for; again works', async () => {
    const opened = vi.fn(async () => detector);
    make({ openDetector: opened });
    page.visibilityState = 'hidden';
    camera.start();
    expect(devices.questions).toHaveLength(0);
    expect(opened).not.toHaveBeenCalled();
    expect(state()).toBe('hidden');
    page.visibilityState = 'visible';
    await open();
  });

  it('7: a page that hides without a word before the answer: the stream is stopped', async () => {
    camera.start();
    page.visibilityState = 'hidden';
    await answer();
    expect([state(), live()]).toEqual(['hidden', []]);
    expect(video.play).not.toHaveBeenCalled();
    page.visibilityState = 'visible';
    await open();
  });

  it.each([true, false])(
    '8: back from the cache of the browser (persisted: %s)',
    async (persisted) => {
      const turn = (type: string) =>
        page.defaultView.dispatchEvent(Object.assign(new Event(type), { persisted }));
      const track = await open();
      camera.start();
      turn('pagehide');
      expect(state()).toBe('hidden');
      const [told, read] = [views.length, detector.frames.length];
      turn('pageshow');
      page.say('visibilitychange');
      // Held back while the page was away.
      const late = await answer();
      track.end();
      late.end();
      await time.pass(5_000);
      expect(views).toHaveLength(told);
      expect(detector.frames).toHaveLength(read);
      expect(live()).toEqual([]);
    },
  );

  it.each<['before' | 'after']>([['before'], ['after']])(
    '9: the phone slept for two hours, %s the frame was read',
    async (when) => {
      detector.held = when === 'after';
      detector.next.push([]);
      await open();
      detector.next.push([CODE]);
      time.sleep(2 * HOUR);
      const read = detector.frames.length;
      if (when === 'after') detector.answer([CODE]);
      await time.pass(when === 'after' ? 0 : 150);
      expect([state(), live()]).toEqual(['ended', []]);
      expect(detector.frames).toHaveLength(read);
      expect(onCodes).not.toHaveBeenCalled();
    },
  );
});

describe('the camera, a track that gives nothing', () => {
  it('10: muted: nothing is read; it goes on within 2 s, with nothing remembered', async () => {
    const track = await open();
    await time.pass(300);
    const read = detector.frames.length;
    track.mute(true);
    expect(onBreak).toHaveBeenCalledTimes(1);
    await time.pass(1_999);
    expect(detector.frames).toHaveLength(read);
    expect(state()).toBe('on');
    track.mute(false);
    await time.pass(10_000);
    expect(state()).toBe('on');
    expect(detector.frames.length).toBeGreaterThan(read + 50);
    // The next one has its own 2 s.
    track.mute(true);
    await time.pass(1_999);
    expect(state()).toBe('on');
    await time.pass(1);
    expect([state(), live()]).toEqual(['stopped', []]);
  });

  it('10: what was read of a frame from before it is not used', async () => {
    detector.held = true;
    const track = await open();
    track.mute(true);
    detector.answer([CODE]);
    await time.pass(500);
    track.mute(false);
    await time.pass(150);
    expect(onCodes).not.toHaveBeenCalled();
    // The same when it is over before the answer comes.
    track.mute(true);
    track.mute(false);
    detector.answer([CODE]);
    await time.pass(150);
    expect(onCodes).not.toHaveBeenCalled();
    detector.answer([CODE]);
    await settle();
    expect(onCodes).toHaveBeenCalledTimes(1);
  });

  it('10: a frame that was on its way when it was muted is not read', async () => {
    let bring: () => void = () => {};
    frames.wait = new Promise((resolve) => {
      bring = resolve;
    });
    const track = await open();
    track.mute(true);
    bring();
    await settle();
    expect(frames.made.map((one) => one.closed)).toEqual([1]);
    expect(detector.frames).toHaveLength(0);
  });

  it('10: a stream that comes muted gets the same 2 s, also while its picture starts', async () => {
    const quick = new PretendTrack('back');
    quick.muted = true;
    await open(quick);
    await time.pass(1_000);
    expect(detector.frames).toHaveLength(0);
    quick.mute(false);
    await time.pass(1_500);
    expect(state()).toBe('on');
    expect(detector.frames.length).toBeGreaterThan(5);

    const never = new PretendTrack('back');
    never.muted = true;
    video.held = true;
    camera.start();
    await answerWith(never);
    await time.pass(1_999);
    expect(state()).toBe('opening');
    await time.pass(1);
    expect([state(), live()]).toEqual(['stopped', []]);
  });

  it('10: a hidden page is the better reason', async () => {
    const first = await open();
    first.mute(true);
    page.hide();
    expect(state()).toBe('hidden');
    await time.pass(5_000);
    expect(state()).toBe('hidden');
    page.visibilityState = 'visible';
    // Hidden without a word.
    const second = await open();
    second.mute(true);
    page.visibilityState = 'hidden';
    await time.pass(2_000);
    expect(state()).toBe('hidden');
  });

  it('11: a track that had ended before it came, or ends while its picture starts', async () => {
    const dead = new PretendTrack('dead');
    dead.readyState = 'ended';
    camera.start();
    await answerWith(dead);
    expect([state(), shown()]).toEqual(['stopped', null]);

    video.held = true;
    camera.start();
    (await answer()).end();
    expect([state(), shown()]).toEqual(['stopped', null]);

    camera.start();
    const track = await answer();
    // Its event was lost.
    track.readyState = 'ended';
    video.begin();
    await settle();
    expect([state(), shown()]).toEqual(['stopped', null]);
    expect(views.map((one) => one.state)).not.toContain('on');
  });

  it('12: unplugged: stopped, and no frame is read after it', async () => {
    const track = await open();
    const read = detector.frames.length;
    track.end();
    expect(state()).toBe('stopped');
    await time.pass(5_000);
    expect(detector.frames).toHaveLength(read);
  });
});

describe('13: the list of cameras and the chosen one', () => {
  it('codes are read without the list; it changes nothing after closing', async () => {
    let tell: (all: MediaDeviceInfo[]) => void = () => {};
    vi.spyOn(devices.real(), 'enumerateDevices').mockImplementation(
      () =>
        new Promise((resolve) => {
          tell = resolve;
        }),
    );
    detector.next.push([CODE]);
    await open();
    expect(onCodes).toHaveBeenCalledTimes(1);
    await time.pass(1_000);
    expect(detector.frames.length).toBeGreaterThan(5);
    camera.letGo();
    const told = views.length;
    tell(['a', 'b'].map((deviceId) => ({ kind: 'videoinput', deviceId }) as MediaDeviceInfo));
    await settle();
    expect(views).toHaveLength(told);
    camera.start();
    expect(views.at(-1)?.canChange).toBe(false);
  });

  it.each(['OverconstrainedError', 'NotFoundError'])(
    'a chosen camera that is gone (%s) is stopped; again asks for any',
    async (name) => {
      devices.names = ['back', 'front'];
      await open();
      camera.change();
      expect(devices.last.constraints).toMatchObject({ video: { deviceId: { exact: 'front' } } });
      devices.last.refuse(name);
      await settle();
      expect(state()).toBe('stopped');
      camera.start();
      const { video: wish } = devices.last.constraints as { video: MediaTrackConstraints };
      expect(wish.deviceId).toBeUndefined();
      expect(wish.facingMode).toEqual({ ideal: 'environment' });
      // Nothing was chosen now: there is no camera.
      devices.last.refuse(name);
      await settle();
      expect(state()).toBe('noCamera');
    },
  );
});

describe('14: the light', () => {
  const torch = () => views.at(-1)?.torch;

  it('is shown as the camera says, not as it was wished', async () => {
    const track = new PretendTrack('back', true);
    track.passOver = true;
    await open(track);
    camera.setTorch(true);
    await settle();
    expect(track.asked).toHaveLength(1);
    expect(torch()).toBe(false);
    track.passOver = false;
    camera.setTorch(true);
    await settle();
    expect(torch()).toBe(true);
    // Refused: as it was.
    track.refuse = true;
    camera.setTorch(false);
    await settle();
    expect(torch()).toBe(true);
  });

  it('is shown as wished where the camera does not say', async () => {
    const track = new PretendTrack('back', true);
    track.lit = undefined;
    await open(track);
    expect(torch()).toBe(false);
    camera.setTorch(true);
    await settle();
    expect(torch()).toBe(true);
    track.refuse = true;
    camera.setTorch(false);
    await settle();
    expect(torch()).toBe(true);
  });

  it('is shown as on when it is on already', async () => {
    const track = new PretendTrack('back', true);
    track.lit = true;
    await open(track);
    expect(torch()).toBe(true);
  });

  it('takes one wish at a time', async () => {
    const track = new PretendTrack('back', true);
    let answered: () => void = () => {};
    track.wait = new Promise((resolve) => {
      answered = resolve;
    });
    await open(track);
    camera.setTorch(true);
    camera.setTorch(false);
    camera.setTorch(true);
    expect(track.asked).toHaveLength(1);
    answered();
    await settle();
    expect(torch()).toBe(true);
    camera.setTorch(false);
    await settle();
    expect(track.asked).toHaveLength(2);
    expect(torch()).toBe(false);
  });

  it('an answer of the old camera says nothing of the new one', async () => {
    devices.names = ['back', 'front'];
    const track = new PretendTrack('back', true);
    let answered: () => void = () => {};
    track.wait = new Promise((resolve) => {
      answered = resolve;
    });
    await open(track);
    camera.setTorch(true);
    camera.change();
    const front = await answerWith(new PretendTrack('front', true));
    answered();
    await settle();
    expect(torch()).toBe(false);
    // And it does not keep the new one waiting.
    camera.setTorch(true);
    expect(front.asked).toHaveLength(1);
    await settle();
    expect(torch()).toBe(true);
  });

  it.each([
    [[false, true], false],
    [[false], null],
  ])('a camera whose light can be %j', async (able, is) => {
    const track = new PretendTrack('back', able);
    await open(track);
    expect(torch()).toBe(is);
  });
});

describe('the loop that reads', () => {
  it('17: closing while the first way opens tells it so, and opens no other', async () => {
    const second = vi.fn(async () => new PretendDetector());
    let come: (late: PretendDetector) => void = () => {};
    const first = () =>
      new Promise<PretendDetector>((resolve) => {
        come = resolve;
      });
    make({ openDetector: (signal) => openDetector(['qr'], [first, second], { time, signal }) });
    await open();
    camera.letGo();
    // Its 25 s too are over in the same turn.
    expect(time.timers.size).toBe(0);
    await settle();
    come(detector);
    await time.pass(30_000);
    expect(detector.closed).toBe(1);
    expect(second).not.toHaveBeenCalled();
    expect(state()).toBe('off');
  });

  it('17, 24: closing while a frame is read opens no other way and leaves no frame', async () => {
    detector.held = true;
    detector.failsWhenClosed = false;
    const second = vi.fn(async () => new PretendDetector());
    make({
      openDetector: (signal) =>
        openDetector(['qr'], [async () => detector, second], { time, signal }),
    });
    await open();
    await time.pass(150);
    expect(detector.frames).toHaveLength(1);
    camera.letGo();
    expect(time.timers.size).toBe(0);
    await settle();
    expect(frames.made.map((one) => one.closed)).toEqual([1]);
    expect(second).not.toHaveBeenCalled();
    expect(state()).toBe('off');
  });

  it('18: an answer after the end: no code, no state, the frame closed', async () => {
    detector.held = true;
    detector.failsWhenClosed = false;
    await open();
    camera.letGo();
    const told = views.length;
    detector.answer([CODE]);
    await settle();
    expect(onCodes).not.toHaveBeenCalled();
    expect(views).toHaveLength(told);
    expect(frames.made.map((one) => one.closed)).toEqual([1]);
  });

  it('38: a frame that held nothing is told of too, but not one from before a break', async () => {
    const onNothing = vi.fn();
    make({ onNothing });
    detector.next.push([], [CODE]);
    const track = await open();
    expect(onNothing.mock.calls).toEqual([[1_000_000]]);
    await time.pass(150);
    expect(onNothing).toHaveBeenCalledTimes(1);
    expect(onCodes).toHaveBeenCalledTimes(1);
    detector.held = true;
    await time.pass(150);
    track.mute(true);
    detector.answer([]);
    await settle();
    expect(onNothing).toHaveBeenCalledTimes(1);
  });

  it('19: a way that never answers: the next one goes on with a new frame', async () => {
    detector.held = true;
    detector.failsWhenClosed = false;
    const second = new PretendDetector([CODE]);
    make({
      openDetector: (signal) =>
        openDetector(['qr'], [async () => detector, async () => second], { time, signal }),
    });
    await open();
    await time.pass(150);
    expect(detector.frames).toHaveLength(1);
    await time.pass(3_999);
    expect(second.frames).toHaveLength(0);
    await time.pass(1);
    expect(detector.closed).toBe(1);
    expect(second.frames).toHaveLength(1);
    expect(second.frames[0]).not.toBe(detector.frames[0]);
    expect(onCodes).toHaveBeenCalledTimes(1);
    expect(state()).toBe('on');
  });

  it('23: never two frames at once, made or read, and none is made up for', async () => {
    const going = { made: 0, read: 0, most: 0 };
    const waits: (() => void)[] = [];
    vi.stubGlobal('createImageBitmap', async (source: unknown) => {
      going.made += 1;
      going.most = Math.max(going.most, going.made + going.read);
      await new Promise<void>((resolve) => waits.push(resolve));
      going.made -= 1;
      return frames.create(source);
    });
    const detect = detector.detect.bind(detector);
    vi.spyOn(detector, 'detect').mockImplementation(async (frame, options) => {
      going.read += 1;
      going.most = Math.max(going.most, going.made + going.read);
      await new Promise<void>((resolve) => waits.push(resolve));
      going.read -= 1;
      return detect(frame, options);
    });
    await open();
    for (let step = 1; step <= 6; step += 1) {
      await time.pass(1_000);
      // One thing waits, whatever time has gone by.
      expect(waits).toHaveLength(step);
      waits.at(-1)?.();
      await settle();
    }
    expect(going.most).toBe(1);
    expect(detector.frames).toHaveLength(3);
    for (const go of waits) go();
    camera.letGo();
    await settle();
    waits.at(-1)?.();
    await settle();
  });

  it('23: after three changes of the camera there is still one loop', async () => {
    devices.names = ['back', 'front'];
    await open();
    for (let i = 0; i < 3; i += 1) {
      // In the middle of a beat: the old loop waits for its next one.
      await time.pass(70);
      camera.change();
      await answer(i % 2 ? 'back' : 'front');
    }
    const read = detector.frames.length;
    await time.pass(1_500);
    expect(detector.frames.length - read).toBe(10);
  });

  it('24: a frame that comes after the end, or that no way could read, is closed', async () => {
    let bring: () => void = () => {};
    frames.wait = new Promise((resolve) => {
      bring = resolve;
    });
    await open();
    camera.letGo();
    bring();
    await settle();
    expect(frames.made.map((one) => one.closed)).toEqual([1]);

    const failing = async () => new PretendDetector(new Error('SECRET'));
    make({ openDetector: (signal) => openDetector(['qr'], [failing, failing], { time, signal }) });
    camera.start();
    await answer();
    await time.pass(150);
    expect(state()).toBe('readerFailed');
    expect(frames.made.map((one) => one.closed)).toEqual([1, 1]);
  });

  it('25: no frame is made before the video has a picture with a width', async () => {
    video.readyState = 1;
    await open();
    await time.pass(3_000);
    expect(frames.parts).toHaveLength(0);
    video.readyState = 2;
    video.videoWidth = 0;
    await time.pass(3_000);
    expect(frames.parts).toHaveLength(0);
    expect(state()).toBe('on');
    video.videoWidth = 1280;
    await time.pass(150);
    expect(detector.options).toEqual([{ kind: 'camera', attempt: 0 }]);
  });

  it('25: a refused frame is no fault of the way; ten in a row are a failed camera', async () => {
    const second = vi.fn(async () => new PretendDetector());
    make({
      openDetector: (signal) =>
        openDetector(['qr'], [async () => detector, second], { time, signal }),
    });
    frames.refuse = true;
    await open();
    await time.pass(9 * 150);
    expect(frames.parts).toHaveLength(9);
    frames.refuse = false;
    await time.pass(150);
    expect(detector.frames).toHaveLength(1);
    frames.refuse = true;
    await time.pass(9 * 150);
    expect(state()).toBe('on');
    await time.pass(150);
    expect([state(), live()]).toEqual(['failed', []]);
    expect(second).not.toHaveBeenCalled();
  });
});

describe('26: the two clocks', () => {
  it('set back by an hour at second 30: a frame at each beat, off at 60 s', async () => {
    await open();
    await time.pass(30_000);
    time.wall -= HOUR;
    const read = detector.frames.length;
    await time.pass(29_999);
    expect(state()).toBe('on');
    expect(detector.frames.length - read).toBeGreaterThanOrEqual(199);
    await time.pass(1);
    expect([state(), live()]).toEqual(['ended', []]);
  });

  it('set back while a frame is read: the next one comes at its beat', async () => {
    detector.held = true;
    await open();
    time.wall -= HOUR;
    detector.answer();
    await time.pass(150);
    expect(detector.frames).toHaveLength(2);
  });

  it('set back, and the timer is late: off by the even clock', async () => {
    const after = time.after.bind(time);
    vi.spyOn(time, 'after').mockImplementation((ms, act) =>
      after(ms >= 60_000 ? ms * 100 : ms, act),
    );
    await open();
    time.wall -= HOUR;
    await time.pass(60_000);
    expect([state(), live()]).toEqual(['ended', []]);
  });

  it('the even one stood still for two hours: off at the next beat', async () => {
    await open();
    time.sleep(2 * HOUR);
    await time.pass(150);
    expect([state(), live()]).toEqual(['ended', []]);
  });

  it('a code comes with the time of the even clock', async () => {
    detector.next.push([], [CODE]);
    await open();
    time.wall -= HOUR;
    await time.pass(150);
    expect(onCodes.mock.calls).toEqual([[[CODE], 1_000_150]]);
  });
});

describe('39: only what is seen of the picture is read', () => {
  it.each([
    ['1280 x 720 in 4 : 3', [1280, 720], [320, 240], [160, 0, 960, 720]],
    ['720 x 1280 in 4 : 3', [720, 1280], [320, 240], [0, 370, 720, 540]],
    ['1280 x 720 in an upright box', [1280, 720], [300, 400], [370, 0, 540, 720]],
    ['640 x 480 in 4 : 3', [640, 480], [320, 240], [0, 0, 640, 480]],
    ['no size on the page', [1280, 720], [0, 0], []],
  ])('%s', async (_name, [width = 0, height = 0], [boxWidth = 0, boxHeight = 0], part) => {
    Object.assign(video, {
      videoWidth: width,
      videoHeight: height,
      clientWidth: boxWidth,
      clientHeight: boxHeight,
    });
    await open();
    expect(frames.parts).toEqual([part]);
  });

  it('goes by the size at each frame: a phone is turned', async () => {
    Object.assign(video, { clientWidth: 320, clientHeight: 240 });
    await open();
    Object.assign(video, { videoWidth: 720, videoHeight: 1280 });
    await time.pass(150);
    expect(frames.parts).toEqual([
      [160, 0, 960, 720],
      [0, 370, 720, 540],
    ]);
  });
});

describe('40: a picture is read once', () => {
  it('no new picture: nothing is read; a new one goes on; nobody asks after the end', async () => {
    video.saysPictures();
    detector.next.push([CODE], [CODE]);
    await open();
    await time.pass(1_000);
    expect(detector.frames).toHaveLength(0);
    video.newPicture();
    await time.pass(3_000);
    expect(detector.frames).toHaveLength(1);
    expect(onCodes).toHaveBeenCalledTimes(1);
    expect(state()).toBe('on');
    // Three pictures within a beat are one frame.
    for (let i = 0; i < 3; i += 1) video.newPicture();
    await time.pass(3_000);
    expect(detector.frames).toHaveLength(2);
    expect(video.asked.size).toBe(1);
    camera.letGo();
    expect(video.asked.size).toBe(0);
  });

  it('the first picture is read when it is told of, not a beat later; the beat goes on', async () => {
    video.saysPictures();
    detector.next.push([CODE]);
    await open();
    await time.pass(3);
    video.newPicture();
    await settle();
    expect(detector.frames).toHaveLength(1);
    expect(onCodes.mock.calls).toEqual([[[CODE], 1_000_003]]);
    // One loop and not two, and no frame sooner than a beat after the first.
    video.newPicture();
    await time.pass(149);
    expect(detector.frames).toHaveLength(1);
    await time.pass(1);
    expect(detector.frames).toHaveLength(2);
    for (let i = 0; i < 10; i += 1) {
      video.newPicture();
      await time.pass(150);
    }
    expect(detector.frames).toHaveLength(12);
  });

  it('the first picture comes when the 60 s are over: off, and nobody asks any more', async () => {
    video.saysPictures();
    await open();
    time.sleep(2 * HOUR);
    video.newPicture();
    expect([state(), live()]).toEqual(['ended', []]);
    expect(video.asked.size).toBe(0);
    expect(frames.parts).toHaveLength(0);
  });

  it('a picture that comes while the one before is read is a new one', async () => {
    video.saysPictures();
    detector.held = true;
    await open();
    video.newPicture();
    await time.pass(150);
    expect(detector.frames).toHaveLength(1);
    video.newPicture();
    detector.answer();
    await time.pass(150);
    expect(detector.frames).toHaveLength(2);
  });

  it('a picture that is told of after it was read is no new one', async () => {
    video.saysPictures();
    await open();
    video.newPicture();
    const taken = time.clock;
    await time.pass(150);
    expect(detector.frames).toHaveLength(1);
    // Shown a moment before the frame was taken.
    video.newPicture(taken - 10);
    await time.pass(3_000);
    expect(detector.frames).toHaveLength(1);
    video.newPicture(time.clock);
    await time.pass(150);
    expect(detector.frames).toHaveLength(2);
  });

  it('nor is one lost that comes while the frame is made', async () => {
    video.saysPictures();
    let bring: () => void = () => {};
    frames.wait = new Promise((resolve) => {
      bring = resolve;
    });
    await open();
    video.newPicture();
    await time.pass(150);
    expect(frames.parts).toHaveLength(1);
    video.newPicture();
    bring();
    await time.pass(150);
    expect(detector.frames).toHaveLength(2);
  });

  it('a picture the browser refused to give is tried again', async () => {
    video.saysPictures();
    await open();
    frames.refuse = true;
    video.newPicture();
    await time.pass(300);
    expect(detector.frames).toHaveLength(0);
    frames.refuse = false;
    await time.pass(150);
    expect(detector.frames).toHaveLength(1);
  });

  it('after a change of the camera the old picture is not taken for the new one', async () => {
    devices.names = ['back', 'front'];
    video.saysPictures();
    await open();
    video.newPicture();
    camera.change();
    await answer('front');
    await time.pass(1_000);
    expect(detector.frames).toHaveLength(0);
    expect(video.asked.size).toBe(1);
  });

  it('a browser that does not say: every beat is read', async () => {
    await open();
    await time.pass(1_500);
    expect(detector.frames).toHaveLength(11);
  });
});

// Row 6 of the table of TIP10S10, with readers that do not know that nobody waits any more; how the
// component asks for it is in `component-rare.test.tsx`.
describe('S10, 6: another reader for the same camera', () => {
  it('one that comes late is closed and reads nothing', async () => {
    const answers: ((one: PretendDetector) => void)[] = [];
    const signals: AbortSignal[] = [];
    make({
      openDetector: (signal) => {
        signals.push(signal);
        return new Promise((resolve) => answers.push(resolve));
      },
    });
    const track = await open();
    camera.reopen();
    expect(signals.map((one) => one.aborted)).toEqual([true, false]);
    const [late, mine] = [new PretendDetector([CODE]), new PretendDetector()];
    answers[0]?.(late);
    await settle();
    expect(late.closed).toBe(1);
    expect(views.at(-1)?.ready).toBe(false);
    answers[1]?.(mine);
    await time.pass(300);
    expect(views.at(-1)).toMatchObject({ state: 'on', ready: true });
    expect(late.frames).toHaveLength(0);
    expect(mine.frames.length).toBeGreaterThan(0);
    expect(onCodes).not.toHaveBeenCalled();
    expect(track.stops).toBe(0);
    camera.letGo();
    camera.reopen();
    expect(answers).toHaveLength(2);
  });

  it('what the old one answers late, and a frame made for it, go nowhere', async () => {
    const readers = Array.from({ length: 3 }, () => new PretendDetector());
    for (const one of readers) one.failsWhenClosed = false;
    const [first, second, third] = readers as [PretendDetector, PretendDetector, PretendDetector];
    first.held = true;
    const waiting = [...readers];
    make({ openDetector: async () => waiting.shift() as PretendDetector });
    await open();
    expect(first.frames).toHaveLength(1);
    camera.reopen();
    first.answer([CODE]);
    await settle();
    expect(onCodes).not.toHaveBeenCalled();
    let bring = () => {};
    frames.wait = new Promise((resolve) => {
      bring = resolve;
    });
    await time.pass(150);
    const read = second.frames.length;
    camera.reopen();
    frames.wait = null;
    bring();
    await settle();
    expect(second.frames).toHaveLength(read);
    await time.pass(300);
    expect(third.frames.length).toBeGreaterThan(0);
    expect(readers.map((one) => one.closed)).toEqual([1, 1, 0]);
    expect(state()).toBe('on');
  });
});
