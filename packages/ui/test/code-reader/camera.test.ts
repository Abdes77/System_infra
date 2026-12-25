import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type CameraOptions,
  type CameraView,
  createCamera,
} from '../../src/components/code-reader/camera.ts';
import type { CodeDetector, FoundCode } from '../../src/components/code-reader/types.ts';
import {
  Counted,
  PretendDetector,
  PretendDevices,
  PretendFrame,
  PretendStream,
  PretendTime,
  PretendTrack,
  settle,
} from './pretend-camera.ts';

const CODE: FoundCode = { text: 'SN-1', format: 'qr' };

class PretendPage extends Counted {
  visibilityState = 'visible';
  defaultView = new Counted();
}

let time: PretendTime;
let devices: PretendDevices;
let page: PretendPage;
let video: { srcObject: unknown; play: ReturnType<typeof vi.fn<() => Promise<void>>> };
let detector: PretendDetector;
let frames: PretendFrame[];
let views: CameraView[];
let onCodes: ReturnType<typeof vi.fn<CameraOptions['onCodes']>>;
let permission: Counted & { state?: string };
let track: PretendTrack;

beforeEach(() => {
  time = new PretendTime();
  devices = new PretendDevices();
  page = new PretendPage();
  video = { srcObject: null, play: vi.fn(async () => {}) };
  detector = new PretendDetector();
  frames = [];
  views = [];
  onCodes = vi.fn();
  permission = Object.assign(new Counted(), { state: 'granted' });
  track = new PretendTrack('back');
  vi.stubGlobal('createImageBitmap', async () => {
    const frame = new PretendFrame();
    frames.push(frame);
    return frame;
  });
  vi.spyOn(navigator.permissions, 'query').mockImplementation(
    async () => permission as unknown as PermissionStatus,
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function make(more: Partial<CameraOptions> = {}) {
  return createCamera({
    video: video as unknown as HTMLVideoElement,
    openDetector: async () => detector,
    onCodes,
    onView: (view) => views.push(view),
    time,
    mediaDevices: devices.real(),
    document: page as unknown as Document,
    ...more,
  });
}

/** An open camera with the picture on. */
async function opened(more: Partial<CameraOptions> = {}) {
  const camera = make(more);
  camera.start();
  devices.last.answer(new PretendStream(track));
  await settle();
  expect(view().state).toBe('on');
  expect(video.srcObject).not.toBeNull();
  return camera;
}

const view = () => views.at(-1) as CameraView;

/** Nothing of a camera is left: no track, no picture, no listener, no timer, no reader. */
function expectAllGone(...tracks: PretendTrack[]) {
  for (const one of tracks) {
    expect(one.stops).toBe(1);
    expect(one.listeners).toBe(0);
  }
  expect(video.srcObject).toBeNull();
  expect(page.listeners).toBe(0);
  expect(page.defaultView.listeners).toBe(0);
  expect(permission.listeners).toBe(0);
  expect(time.timers.size).toBe(0);
  expect(detector.closed).toBe(1);
}

/** A stream that comes after the end is stopped and changes nothing; so is a refusal. */
async function expectLateAnswersIgnored(end: (camera: ReturnType<typeof make>) => unknown) {
  for (const late of ['stream', 'refusal'] as const) {
    detector = new PretendDetector();
    track = new PretendTrack('back');
    page.visibilityState = 'visible';
    const camera = make();
    camera.start();
    const question = devices.last;
    await settle();
    await end(camera);
    const told = views.length;
    const second = new PretendTrack('second');
    if (late === 'stream') question.answer(new PretendStream(track, second));
    else question.refuse('NotAllowedError');
    await settle();
    expect(views).toHaveLength(told);
    expect(video.play).not.toHaveBeenCalled();
    expectAllGone(...(late === 'stream' ? [track, second] : []));
  }
}

describe('the camera, opening', () => {
  it('asks for the camera at the back, 1280 wide and without sound', async () => {
    await opened();
    expect(devices.questions.map((q) => q.constraints)).toEqual([
      { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false },
    ]);
    expect(views.map((v) => v.state)).toEqual(['opening', 'opening', 'on', 'on']);
    expect(view()).toEqual({ state: 'on', ready: true, torch: null, canChange: false });
  });

  it.each([
    ['NotAllowedError', 'notAllowed'],
    ['SecurityError', 'notAllowed'],
    ['NotFoundError', 'noCamera'],
    ['OverconstrainedError', 'noCamera'],
    ['NotReadableError', 'busy'],
    ['AbortError', 'failed'],
    ['Whatever', 'failed'],
  ])('says for %s: %s, and holds nothing', async (name, state) => {
    make().start();
    devices.last.refuse(name);
    await settle();
    expect(view().state).toBe(state);
    expect(JSON.stringify(views)).not.toContain('SECRET');
    expectAllGone();
  });

  it('takes a browser that throws at once as a refusal', async () => {
    vi.spyOn(devices, 'getUserMedia').mockImplementation(() => {
      throw new DOMException('SECRET', 'NotReadableError');
    });
    make().start();
    await settle();
    expect(view().state).toBe('busy');
    expectAllGone();
  });

  it('says noCamera where the browser has no mediaDevices, and opens no reader', () => {
    const openDetector = vi.fn(async () => detector);
    make({ mediaDevices: null, openDetector }).start();
    expect(view().state).toBe('noCamera');
    expect(openDetector).not.toHaveBeenCalled();
    expect(page.listeners).toBe(0);
    expect(time.timers.size).toBe(0);
  });

  it('is stopped when the picture is refused, or the camera has ended already', async () => {
    video.play.mockRejectedValueOnce(new DOMException('SECRET', 'NotAllowedError'));
    make().start();
    devices.last.answer(new PretendStream(track));
    await settle();
    expect(view().state).toBe('failed');
    expectAllGone(track);

    detector = new PretendDetector();
    const ended = new PretendTrack('back');
    ended.readyState = 'ended';
    make().start();
    devices.last.answer(new PretendStream(ended));
    await settle();
    expect(view().state).toBe('stopped');
    expectAllGone(ended);
  });
});

describe('the camera, looking', () => {
  it('gives one frame at a time to the reader, about every 150 ms, numbered from 0', async () => {
    let answer: (codes: FoundCode[]) => void = () => {};
    const detect = vi.spyOn(detector, 'detect').mockImplementation(async (frame) => {
      const codes = await new Promise<FoundCode[]>((resolve) => {
        answer = resolve;
      });
      frame.close();
      return codes;
    });
    await opened();
    expect(detect).toHaveBeenCalledTimes(1);
    await time.pass(1000);
    expect(detect).toHaveBeenCalledTimes(1);
    answer([]);
    await time.pass(0);
    expect(detect).toHaveBeenCalledTimes(2);
    answer([CODE]);
    await time.pass(149);
    expect(detect).toHaveBeenCalledTimes(2);
    await time.pass(1);
    expect(detect).toHaveBeenCalledTimes(3);
    expect(detect.mock.calls.map(([, options]) => options)).toEqual([
      { kind: 'camera', attempt: 0 },
      { kind: 'camera', attempt: 1 },
      { kind: 'camera', attempt: 2 },
    ]);
    // With the time of the frame, not the one of the answer.
    expect(onCodes.mock.calls).toEqual([[[CODE], 1_001_000]]);
  });

  it('waits for the reader and for the first picture without numbering a frame', async () => {
    let give: (reader: CodeDetector) => void = () => {};
    await opened({
      openDetector: () =>
        new Promise((resolve) => {
          give = resolve;
        }),
    });
    expect(view().ready).toBe(false);
    await time.pass(600);
    expect(frames).toHaveLength(0);
    vi.stubGlobal('createImageBitmap', async () => {
      throw new DOMException('SECRET', 'InvalidStateError');
    });
    give(detector);
    await time.pass(600);
    expect(view()).toMatchObject({ state: 'on', ready: true });
    vi.stubGlobal('createImageBitmap', async () => new PretendFrame());
    await time.pass(150);
    expect(detector.options[0]).toEqual({ kind: 'camera', attempt: 0 });
  });

  it('is off with readerFailed when no reader opens or the last one fails', async () => {
    make({ openDetector: () => Promise.reject(new Error('SECRET')) }).start();
    const question = devices.last;
    await settle();
    expect(view().state).toBe('readerFailed');
    question.answer(new PretendStream(track));
    await settle();
    expect(track.stops).toBe(1);

    track = new PretendTrack('back');
    detector = new PretendDetector([], new Error('SECRET'));
    await opened();
    await time.pass(150);
    expect(view().state).toBe('readerFailed');
    expectAllGone(track);
    expect(frames.map((frame) => frame.closed)).toEqual([1, 1]);
  });
});

describe('the camera, off in the same call', () => {
  it('when it is let go, also twice', async () => {
    const camera = await opened();
    await time.pass(500);
    camera.letGo();
    expectAllGone(track);
    expect(view()).toEqual({ state: 'off', ready: false, torch: null, canChange: false });
    const told = views.length;
    camera.letGo();
    expectAllGone(track);
    expect(views).toHaveLength(told);
  });

  it('when a code is found: no second one, whatever the reader still answers', async () => {
    detector = new PretendDetector([CODE], [CODE], [CODE]);
    const stops: number[] = [];
    const camera = make();
    onCodes.mockImplementation(() => {
      camera.letGo();
      stops.push(track.stops);
    });
    camera.start();
    devices.last.answer(new PretendStream(track));
    await settle();
    expect(stops).toEqual([1]);
    expectAllGone(track);
    await time.pass(1000);
    expect(onCodes).toHaveBeenCalledTimes(1);
  });

  it('when a frame or an answer of the reader is still on its way', async () => {
    let answer: (codes: FoundCode[]) => void = () => {};
    const detect = vi.spyOn(detector, 'detect').mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    let camera = await opened();
    camera.letGo();
    answer([CODE]);
    await settle();
    expect(onCodes).not.toHaveBeenCalled();
    expectAllGone(track);

    // A reader that is closed under its work rejects: the frame is closed, nothing is said.
    detector = new PretendDetector();
    let fail: (error: Error) => void = () => {};
    vi.spyOn(detector, 'detect').mockImplementation(
      () =>
        new Promise((_, reject) => {
          fail = reject;
        }),
    );
    track = new PretendTrack('back');
    camera = await opened();
    camera.letGo();
    fail(new Error('closed'));
    await settle();
    expect(frames.at(-1)?.closed).toBe(1);
    expect(view().state).toBe('off');

    detector = new PretendDetector();
    let bring: (frame: PretendFrame) => void = () => {};
    vi.stubGlobal(
      'createImageBitmap',
      () =>
        new Promise((resolve) => {
          bring = resolve;
        }),
    );
    track = new PretendTrack('back');
    camera = await opened();
    camera.letGo();
    const late = new PretendFrame();
    bring(late);
    await settle();
    expect(late.closed).toBe(1);
    expect(detector.frames).toHaveLength(0);
    expect(detect).toHaveBeenCalledTimes(1);
  });

  it('when the page is hidden, by either event; coming back does not start it', async () => {
    let camera = await opened();
    page.say('visibilitychange');
    expect(track.stops).toBe(0);
    page.visibilityState = 'hidden';
    page.say('visibilitychange');
    expectAllGone(track);
    expect(view().state).toBe('hidden');
    page.visibilityState = 'visible';
    page.say('visibilitychange');
    page.defaultView.say('pageshow');
    await time.pass(1000);
    expect(devices.questions).toHaveLength(1);

    detector = new PretendDetector();
    track = new PretendTrack('back');
    camera = await opened();
    page.defaultView.say('pagehide');
    expectAllGone(track);
    expect(view().state).toBe('hidden');

    detector = new PretendDetector();
    track = new PretendTrack('back');
    camera.start();
    devices.last.answer(new PretendStream(track));
    await settle();
    expect(view().state).toBe('on');
  });

  it('after 60 s by the timer, while the reader does not answer', async () => {
    vi.spyOn(detector, 'detect').mockImplementation(() => new Promise(() => {}));
    await opened();
    await time.pass(59_999);
    expect(track.stops).toBe(0);
    await time.pass(1);
    expectAllGone(track);
    expect(view().state).toBe('ended');
  });

  it('after 60 s by the clock, when the timer of a device that slept is late', async () => {
    const after = time.after.bind(time);
    vi.spyOn(time, 'after').mockImplementation((ms, act) =>
      after(ms >= 60_000 ? ms * 100 : ms, act),
    );
    await opened();
    await time.pass(59_850);
    expect(track.stops).toBe(0);
    await time.pass(150);
    expectAllGone(track);
    expect(view().state).toBe('ended');
  });

  it('after 60 s by the clock, when the reader answers first on a device that slept', async () => {
    let answer: (codes: FoundCode[]) => void = () => {};
    vi.spyOn(detector, 'detect').mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await opened();
    // Asleep: the clock goes on and no timer rings.
    time.clock += 3_600_000;
    answer([CODE]);
    await settle();
    expect(onCodes).not.toHaveBeenCalled();
    expectAllGone(track);
    expect(view().state).toBe('ended');
  });

  it('counts the 60 s anew when it is told to', async () => {
    const camera = await opened();
    await time.pass(50_000);
    camera.extend();
    await time.pass(59_999);
    expect(view().state).toBe('on');
    await time.pass(1);
    expect(view().state).toBe('ended');
    camera.extend();
    expectAllGone(track);
  });

  it('when the camera is unplugged or the permission is taken away', async () => {
    await opened();
    track.say('ended');
    expectAllGone(track);
    expect(view().state).toBe('stopped');

    detector = new PretendDetector();
    track = new PretendTrack('back');
    await opened();
    permission.say('change');
    expect(track.stops).toBe(0);
    permission.state = 'denied';
    permission.say('change');
    expectAllGone(track);
    expect(view().state).toBe('stopped');
  });

  it('needs no answer about the permission', async () => {
    vi.spyOn(navigator.permissions, 'query').mockImplementation(() => {
      throw new TypeError('camera is not a PermissionName');
    });
    const camera = await opened();
    camera.letGo();
    expectAllGone(track);
  });

  it('does not listen to a permission that is told of after the end', async () => {
    let tell: (status: PermissionStatus) => void = () => {};
    vi.spyOn(navigator.permissions, 'query').mockImplementation(
      () =>
        new Promise((resolve) => {
          tell = resolve;
        }),
    );
    const camera = await opened();
    camera.letGo();
    tell(permission as unknown as PermissionStatus);
    await settle();
    expectAllGone(track);
  });
});

describe('the camera, an answer that comes too late', () => {
  it('after closing', () => expectLateAnswersIgnored((camera) => camera.letGo()));
  it('after hiding the page', () =>
    expectLateAnswersIgnored(() => {
      page.visibilityState = 'hidden';
      page.say('visibilitychange');
    }));
  it('after leaving the page', () =>
    expectLateAnswersIgnored(() => page.defaultView.say('pagehide')));
  it('after 60 s', () => expectLateAnswersIgnored(() => time.pass(60_000)));

  it('stops the picture that starts after closing, and closes a late reader', async () => {
    let begin: () => void = () => {};
    video.play.mockImplementation(
      () =>
        new Promise((resolve) => {
          begin = resolve;
        }),
    );
    let give: (reader: CodeDetector) => void = () => {};
    const camera = make({
      openDetector: () =>
        new Promise((resolve) => {
          give = resolve;
        }),
    });
    camera.start();
    devices.last.answer(new PretendStream(track));
    await settle();
    camera.letGo();
    begin();
    give(detector);
    await settle();
    expect(view().state).toBe('off');
    expectAllGone(track);
  });
});

describe('the camera, another one', () => {
  beforeEach(() => {
    devices.names = ['back', 'front', 'wide'];
  });

  it('stops the old one before it asks for the next, and goes round', async () => {
    const camera = await opened();
    expect(view().canChange).toBe(true);
    const ask = devices.getUserMedia.bind(devices);
    const stopsWhenAsked: number[] = [];
    vi.spyOn(devices, 'getUserMedia').mockImplementation((constraints) => {
      stopsWhenAsked.push(track.stops);
      return ask(constraints);
    });
    for (const deviceId of ['front', 'wide', 'back']) {
      camera.change();
      expect(view()).toMatchObject({ state: 'opening', canChange: true });
      expect(devices.last.constraints).toEqual({
        video: { deviceId: { exact: deviceId }, width: { ideal: 1280 } },
        audio: false,
      });
      expect(track.listeners).toBe(0);
      track = new PretendTrack(deviceId);
      devices.last.answer(new PretendStream(track));
      await settle();
      expect(view().state).toBe('on');
    }
    expect(stopsWhenAsked).toEqual([1, 1, 1]);
  });

  it('takes the last of two quick presses, whichever answers first', async () => {
    const camera = await opened();
    camera.change();
    const first = devices.last;
    camera.change();
    const second = devices.last;
    expect(second.constraints).toMatchObject({ video: { deviceId: { exact: 'wide' } } });
    const [front, wide] = [new PretendTrack('front'), new PretendTrack('wide')];
    second.answer(new PretendStream(wide));
    await settle();
    first.answer(new PretendStream(front));
    await settle();
    expect([track.stops, front.stops, wide.stops]).toEqual([1, 1, 0]);
    expect((video.srcObject as PretendStream).tracks).toEqual([wide]);
    expect(view().state).toBe('on');
  });

  it('is not there with one camera or without a list', async () => {
    devices.names = ['back'];
    const camera = await opened();
    camera.change();
    expect(devices.questions).toHaveLength(1);
    vi.spyOn(devices, 'enumerateDevices').mockRejectedValue(new Error('SECRET'));
    track = new PretendTrack('back');
    await opened();
    expect(view()).toMatchObject({ state: 'on', canChange: false });
  });
});

describe('the camera, a list of cameras that comes too late', () => {
  it('changes nothing after the end', async () => {
    let tell: (all: MediaDeviceInfo[]) => void = () => {};
    vi.spyOn(devices.real(), 'enumerateDevices').mockImplementation(
      () =>
        new Promise((resolve) => {
          tell = resolve;
        }),
    );
    const camera = await opened();
    camera.letGo();
    tell(
      ['back', 'front'].map((deviceId) => ({ kind: 'videoinput', deviceId }) as MediaDeviceInfo),
    );
    await settle();
    expect(view()).toMatchObject({ state: 'off', canChange: false });
  });
});

describe('the camera, its light', () => {
  const light = (on: boolean) => ({ advanced: [{ torch: on }] });

  it('is there only when the camera says so', async () => {
    await opened();
    expect(view().torch).toBeNull();
    track = new PretendTrack('back', false);
    const camera = await opened();
    expect(view().torch).toBeNull();
    camera.setTorch(true);
    expect(track.asked).toEqual([]);
  });

  it('goes on and off', async () => {
    track = new PretendTrack('back', true);
    const camera = await opened();
    expect(view().torch).toBe(false);
    camera.setTorch(true);
    await settle();
    expect(view().torch).toBe(true);
    camera.setTorch(false);
    await settle();
    expect(view().torch).toBe(false);
    expect(track.asked).toEqual([light(true), light(false)]);
  });

  it('refused: stays off, and the camera on', async () => {
    track = new PretendTrack('back', true);
    track.refuse = true;
    const camera = await opened();
    camera.setTorch(true);
    await settle();
    expect(view()).toMatchObject({ state: 'on', torch: false });
    expect(track.stops).toBe(0);
  });

  it('is off after a change of camera, and decided anew', async () => {
    devices.names = ['back', 'front'];
    const back = new PretendTrack('back', true);
    track = back;
    const camera = await opened();
    camera.setTorch(true);
    // Its answer comes when the other camera has been asked for already.
    camera.change();
    await settle();
    expect(view()).toMatchObject({ state: 'opening', torch: null });
    devices.last.answer(new PretendStream(new PretendTrack('front')));
    await settle();
    expect(view()).toMatchObject({ state: 'on', torch: null });
    camera.change();
    devices.last.answer(new PretendStream(new PretendTrack('back', true)));
    await settle();
    expect(view()).toMatchObject({ state: 'on', torch: false });
  });
});
