// The files of a message in the block `inboxConversation` (TUI17S10), over the real data layer and
// the stand-in: what is shown, when a link is asked for, and what a press does.
import type { InboxFile } from '@erp/blocks';
import { focusManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, tick } from '../data/helpers.tsx';
import { fieldIdOf, i18n, type MountedBlock, mountBlock } from '../mount-block.tsx';
import { ALL_FEATURES, createStandIn, type StandIn } from './stand-in.ts';

const NOW = Date.parse('2026-12-23T12:00:00.000Z');

/** What watches for an element coming into view; `appear` is the scroll that shows it. */
class Watcher {
  static all = new Set<Watcher>();
  private targets: Element[] = [];
  constructor(private readonly tell: (entries: unknown[]) => void) {
    Watcher.all.add(this);
  }
  observe(target: Element): void {
    this.targets.push(target);
  }
  disconnect(): void {
    Watcher.all.delete(this);
  }
  intersect(isIntersecting: boolean): void {
    this.tell(this.targets.map((target) => ({ target, isIntersecting })));
  }
}
const appear = async (isIntersecting = true) => {
  await act(async () => {
    for (const watcher of [...Watcher.all]) watcher.intersect(isIntersecting);
  });
  await flush();
};

interface Tab {
  opener: unknown;
  closed: boolean;
  close: ReturnType<typeof vi.fn>;
  followed: { href: string; rel: string }[];
}
let tabs: Tab[] = [];
function openTab(): Window {
  const tab: Tab = { opener: window, closed: false, close: vi.fn(), followed: [] };
  const createElement = () => {
    const link = { href: '', rel: '', click: () => tab.followed.push({ ...link }) };
    return link;
  };
  tabs.push(tab);
  return Object.assign(tab, {
    document: { createElement, body: { append() {} } },
  }) as unknown as Window;
}

let mounted: MountedBlock | undefined;
let opened: ReturnType<typeof vi.spyOn>;
let fetched: ReturnType<typeof vi.spyOn>;
// The inbox's data layer is a chunk of its own: loaded here, under real time, so that the first
// page of this file does not wait for its transform while the clock is faked.
beforeAll(async () => {
  await import('../../src/data/inbox/access.ts');
});
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  Watcher.all.clear();
  vi.stubGlobal('IntersectionObserver', Watcher);
  tabs = [];
  opened = vi.spyOn(window, 'open').mockImplementation(openTab);
  fetched = vi.spyOn(globalThis, 'fetch');
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  await act(async () => void (await i18n.changeLanguage('en')));
  focusManager.setFocused(undefined);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const file = (id: string, over: Partial<InboxFile> = {}): InboxFile => ({
  id,
  name: `${id}.png`,
  size: 12_345,
  contentType: 'image/png',
  status: 'clean',
  createdAt: '2026-12-23T08:00:00.000Z',
  ...over,
});
const pdf = (id: string, over: Partial<InboxFile> = {}) =>
  file(id, { name: `${id}.pdf`, contentType: 'application/pdf', ...over });

function withFiles(files: InboxFile[], body = '', features: readonly string[] = ALL_FEATURES) {
  const s = createStandIn({ features });
  const lead = s.addLead('Ada');
  const conversation = s.addConversation(lead, 'email');
  const message = s.addMessage(conversation, { files, body, at: NOW - 60_000 });
  return { s, lead, message };
}

async function show(
  s: StandIn,
  leadId: string,
  hide: string[] = [],
  client?: MountedBlock['client'],
) {
  mounted = await mountBlock({
    type: 'inboxConversation',
    settings: { leadId: { value: leadId } },
    api: s.api,
    features: s.features,
    ...(client ? { client } : {}),
    ...(hide.length > 0 ? { access: { inbox_message: { hide } } } : {}),
  });
  await flush();
  return mounted;
}
const mount = async (files: InboxFile[], body = '') => {
  const made = withFiles(files, body);
  await show(made.s, made.lead);
  return made;
};

const host = () => (mounted as MountedBlock).host;
const item = () => host().querySelector('li[data-message-id]') as HTMLElement;
const bubble = () => item().querySelector('[data-slot="inbox-bubble"]') as HTMLElement;
const attachments = () => host().querySelector('[data-slot="inbox-attachments"]');
const rows = () => [...host().querySelectorAll<HTMLElement>('[data-slot="inbox-file"]')];
const frames = () => [...host().querySelectorAll<HTMLElement>('[data-slot="inbox-picture"]')];
const images = () => [...host().querySelectorAll('img')];
const words = (el: Element | null | undefined) =>
  (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const buttonIn = (el: Element | undefined) => el?.querySelector('button') as HTMLButtonElement;
const press = async (button: HTMLButtonElement) => {
  await act(async () => button.click());
  await flush();
};
/** The browser could not draw the picture. */
const breaks = async (img: HTMLImageElement | undefined) => {
  if (!img) throw new Error('there is no picture');
  await act(async () => void img.dispatchEvent(new Event('error')));
  await flush();
};
const downloads = (s: StandIn) =>
  s.calls.filter((c) => c.procedure === 'files.download').map((c) => c.input);
const asked = (s: StandIn) => s.count('files.info') + s.count('files.download');

describe('nothing is asked for', () => {
  it('without the feature: a message without text says "File"', async () => {
    const without = ALL_FEATURES.filter((f) => f !== 'files.attachments');
    const { s, lead } = withFiles([file('a')], '', without);
    await show(s, lead);
    expect(words(bubble())).toBe('File');
    expect(attachments()).toBe(null);
    expect(Watcher.all.size).toBe(0);
    expect(asked(s)).toBe(0);
  });

  it('without the feature a message with text says as well that it has a file', async () => {
    const without = ALL_FEATURES.filter((f) => f !== 'files.attachments');
    const { s, lead } = withFiles([file('a')], 'See the photo', without);
    await show(s, lead);
    expect([...bubble().children].map(words)).toEqual(['See the photo', 'File']);
    expect(asked(s)).toBe(0);
  });

  it('for an empty field, or a field the member may not see', async () => {
    const { s } = await mount([], 'Just words');
    expect(words(bubble())).toBe('Just words');
    expect(attachments()).toBe(null);
    expect(asked(s)).toBe(0);
    await mounted?.unmount();
    const hidden = withFiles([file('a')], 'Words');
    await show(hidden.s, hidden.lead, ['attachments']);
    expect(words(bubble())).toBe('Words');
    expect(attachments()).toBe(null);
    expect(asked(hidden.s)).toBe(0);
  });
});

describe('a picture', () => {
  it('asks for its link only when in view, once, and keeps its frame', async () => {
    const { s, message } = await mount([file('a')], 'Look');
    expect(words(bubble())).toContain('Look');
    const [frame] = frames();
    expect(frame?.className).toContain('aspect-[4/3]');
    expect(frame?.className).toContain('w-[240px]');
    expect(words(frame)).toBe('a.png');
    expect(images()).toEqual([]);
    await appear(false);
    expect(s.count('files.download')).toBe(0);
    await appear();
    expect(downloads(s)).toMatchObject([{ recordId: message, fileId: 'a', inline: true }]);
    const [img] = images();
    expect(img?.getAttribute('src')).toContain('files.example.test/a');
    expect(img?.alt).toBe('a.png');
    expect(img?.className).toContain('object-contain');
    expect(img?.getAttribute('referrerpolicy')).toBe('no-referrer');
    // The same frame, and nothing to press.
    expect(frames()).toEqual([frame]);
    expect(rows()).toEqual([]);
    expect(frame?.querySelector('button')).toBe(null);
    await appear();
    // Past polls and the link's minute.
    await tick(90_000);
    await appear();
    expect(s.count('files.download')).toBe(1);
    expect(s.count('files.info')).toBe(1);
  });

  it('asks at once in a browser that cannot tell what is in view', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    const { s } = await mount([file('a')]);
    expect(s.count('files.download')).toBe(1);
    expect(images()).toHaveLength(1);
  });

  it('that does not load is a file with "Open", without another link', async () => {
    const { s, message } = await mount([file('a')]);
    await appear();
    await breaks(images()[0]);
    expect(images()).toEqual([]);
    expect(frames()).toEqual([]);
    const [row] = rows();
    expect(words(row)).toBe('a.png12 kBOpen');
    expect(host().querySelector('[role="alert"]')).toBe(null);
    expect(s.count('files.download')).toBe(1);
    // "Open" asks for a new link and shows it in the browser, in a tab of its own.
    s.forget();
    await press(buttonIn(row));
    expect(downloads(s)).toMatchObject([{ recordId: message, fileId: 'a', inline: true }]);
    expect(opened).toHaveBeenCalledTimes(1);
    expect(opened).toHaveBeenCalledWith('', '_blank');
    expect(tabs[0]?.followed).toMatchObject([{ rel: 'noopener noreferrer' }]);
  });

  it('whose link ran out before it was drawn asks once more, then falls back', async () => {
    const { s } = await mount([file('a')]);
    await appear();
    const first = images()[0]?.getAttribute('src');
    await tick(61_000);
    await breaks(images()[0]);
    expect(s.count('files.download')).toBe(2);
    expect(images()[0]?.getAttribute('src')).not.toBe(first);
    await tick(61_000);
    await breaks(images()[0]);
    expect(s.count('files.download')).toBe(2);
    expect(words(rows()[0])).toContain('Open');
  });

  it.each([
    ['CONFLICT', 'file_not_ready', 'This file is not ready yet. Try again in a moment.', 'Open'],
    ['CONFLICT', 'file_blocked', 'This file was blocked for safety.', ''],
    ['CONFLICT', 'files_not_configured', 'Files are not set up. Ask an administrator.', 'Open'],
    ['NOT_FOUND', '', 'This file is not there anymore.', ''],
  ])('whose link is refused (%s %s) is a file with the sentence', async (code, reason, s_, b) => {
    const made = withFiles([file('a')]);
    made.s.refuseNext('files.download', code, reason ? { reason } : undefined);
    await show(made.s, made.lead);
    await appear();
    const [row] = rows();
    expect(words(row)).toBe(`a.png12 kB${b}${s_}`);
    expect(frames()).toEqual([]);
    expect(host().querySelector('[role="alert"]')).toBe(null);
    await appear();
    expect(made.s.count('files.download')).toBe(1);
  });
});

describe('any other file', () => {
  it('is named with its size and "Download", and asks for no link by itself', async () => {
    const { s, message } = await mount([
      pdf('a'),
      file('b', { name: 'b.svg', contentType: 'image/svg+xml', size: 1_234_567 }),
    ]);
    expect(rows().map(words)).toEqual(['a.pdf12 kBDownload', 'b.svg1.2 MBDownload']);
    expect(frames()).toEqual([]);
    expect(Watcher.all.size).toBe(0);
    expect(s.count('files.download')).toBe(0);
    expect(words(bubble())).not.toContain('This message has no text');
    const button = buttonIn(rows()[0]);
    const described = button.getAttribute('aria-describedby') as string;
    expect(document.getElementById(described)?.textContent).toBe('a.pdf');
    expect(button.className).toContain('max-md:h-11');

    await press(button);
    expect(downloads(s)).toEqual([expect.objectContaining({ recordId: message, fileId: 'a' })]);
    expect(downloads(s)[0]).not.toHaveProperty('inline');
    expect(opened).toHaveBeenCalledTimes(1);
    expect(tabs[0]?.opener).toBe(null);
    expect(tabs[0]?.followed).toEqual([
      {
        href: expect.stringContaining('files.example.test/a'),
        rel: 'noopener noreferrer',
        click: expect.any(Function),
      },
    ]);
    expect(tabs[0]?.close).not.toHaveBeenCalled();
    expect(fetched).not.toHaveBeenCalled();
    expect(document.querySelector('iframe')).toBe(null);
  });

  it('opens one tab for a double press and a new link for each later one', async () => {
    const { s } = await mount([pdf('a')]);
    const answer = s.holdNext('files.download');
    const button = buttonIn(rows()[0]);
    await press(button);
    await press(button);
    // The tab is there before the link is.
    expect(opened).toHaveBeenCalledTimes(1);
    expect(tabs[0]?.followed).toEqual([]);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    await act(async () => answer());
    await flush();
    expect(tabs[0]?.followed).toHaveLength(1);
    await press(button);
    expect(opened).toHaveBeenCalledTimes(2);
    expect(s.count('files.download')).toBe(2);
    expect(tabs[1]?.followed[0]?.href).not.toBe(tabs[0]?.followed[0]?.href);
  });

  it('asks for nothing when the browser opens no tab, and says so', async () => {
    const { s } = await mount([pdf('a')]);
    opened.mockImplementation(() => null);
    await press(buttonIn(rows()[0]));
    expect(words(rows()[0]?.querySelector('[role="alert"]'))).toBe(
      'The file could not be opened. Try again.',
    );
    expect(s.count('files.download')).toBe(0);
  });

  it.each([
    ['CONFLICT', 'file_not_ready', 'This file is not ready yet. Try again in a moment.', true],
    ['CONFLICT', 'file_blocked', 'This file was blocked for safety.', false],
    ['CONFLICT', 'files_not_configured', 'Files are not set up. Ask an administrator.', true],
    ['NOT_FOUND', '', 'This file is not there anymore.', false],
    ['INTERNAL_SERVER_ERROR', '', 'The file could not be opened. Try again.', true],
  ])(
    'closes the tab and says why when the link is refused (%s %s)',
    async (code, reason, sentence, stays) => {
      const { s } = await mount([pdf('a')]);
      s.refuseNext('files.download', code, reason ? { reason } : undefined);
      const button = buttonIn(rows()[0]);
      button.focus();
      await press(button);
      expect(words(rows()[0]?.querySelector('[role="alert"]'))).toBe(sentence);
      expect(tabs[0]?.close).toHaveBeenCalledTimes(1);
      expect(tabs[0]?.followed).toEqual([]);
      expect(rows()[0]?.querySelector('button') !== null).toBe(stays);
      // The keyboard stays in the timeline.
      expect(document.activeElement).toBe(stays ? button : host().querySelector('[role="log"]'));
      if (!stays) return;
      await press(button);
      expect(rows()[0]?.querySelector('[role="alert"]')).toBe(null);
      expect(tabs[1]?.followed).toHaveLength(1);
    },
  );

  it.each([
    ['uploading', 'This file is being checked.'],
    ['scanning', 'This file is being checked.'],
    ['infected', 'This file was blocked for safety.'],
    ['failed', 'This file could not be stored.'],
  ] as const)('that is %s has its sentence and no button', async (status, sentence) => {
    const { s } = await mount([file('a', { status }), pdf('b', { status })]);
    await appear();
    expect(rows().map(words)).toEqual([`a.png12 kB${sentence}`, `b.pdf12 kB${sentence}`]);
    expect(attachments()?.querySelector('button, img')).toBe(null);
    expect(s.count('files.download')).toBe(0);
  });

  it('that was being checked is shown when it is ready, and the log does not read it out', async () => {
    const { s, message } = await mount([
      file('a', { status: 'scanning' }),
      pdf('b', { status: 'scanning' }),
    ]);
    expect(rows()).toHaveLength(2);
    s.setFile(message, 'a', 'clean');
    s.setFile(message, 'b', 'clean');
    await tick(5_100);
    await appear();
    expect(images().map((img) => img.alt)).toEqual(['a.png']);
    expect(rows().map(words)).toEqual(['b.pdf12 kBDownload']);
    expect(attachments()?.getAttribute('aria-live')).toBe('off');
    expect(attachments()?.querySelector('[role="alert"], [role="status"]')).toBe(null);
  });
});

describe('the names', () => {
  it('keeps two files with the same name apart', async () => {
    const { s } = await mount([pdf('a', { name: 'offer.pdf' }), pdf('b', { name: 'offer.pdf' })]);
    expect(rows().map(words)).toEqual(['offer.pdf12 kBDownload', 'offer.pdf12 kBDownload']);
    await press(buttonIn(rows()[1]));
    await press(buttonIn(rows()[0]));
    expect(downloads(s)).toMatchObject([{ fileId: 'b' }, { fileId: 'a' }]);
    const ids = rows().map((row) => buttonIn(row).getAttribute('aria-describedby'));
    expect(new Set(ids).size).toBe(2);
  });

  it('cuts a long name, keeps it whole on hover, and reads a name in its own direction', async () => {
    const long = `${'n'.repeat(251)}.pdf`;
    const arabic = 'عرض السعر.pdf';
    await mount([pdf('a', { name: long }), pdf('b', { name: arabic })]);
    const names = rows().map((row) => row.querySelector('[title]') as HTMLElement);
    expect(names.map((n) => n.title)).toEqual([long, arabic]);
    expect(names.map((n) => n.textContent)).toEqual([long, arabic]);
    for (const name of names) {
      expect(name.getAttribute('dir')).toBe('auto');
      expect(name.className).toContain('truncate');
    }
  });

  it('words the size and the button in the other direction', async () => {
    await act(async () => void (await i18n.changeLanguage('ar-XB')));
    await mount([pdf('a')]);
    expect(words(rows()[0])).not.toContain('Download');
    expect(buttonIn(rows()[0]).textContent).toBe(i18n.t('inbox:files.download'));
  });
});

describe('the list of files', () => {
  it('holds its place while it is read, and the log reads out nothing that comes later', async () => {
    const made = withFiles([pdf('a')]);
    const answer = made.s.holdNext('files.info');
    await show(made.s, made.lead);
    expect(words(bubble())).toBe('File');
    expect(attachments()?.getAttribute('aria-live')).toBe('off');
    await act(async () => answer());
    await flush();
    expect(words(rows()[0])).toBe('a.pdf12 kBDownload');
  });

  it.each([
    ['SERVICE_UNAVAILABLE', 'The service is not reachable. Try again in a moment.', true],
    ['INTERNAL_SERVER_ERROR', 'This could not be loaded. Try again.', true],
    ['CONFLICT', 'Files are not set up. Ask an administrator.', true],
    ['NOT_FOUND', 'This file is not there anymore.', false],
  ])('that is refused (%s) says so', async (code, sentence, again) => {
    const made = withFiles([pdf('a')]);
    made.s.refuseNext(
      'files.info',
      code,
      code === 'CONFLICT' ? { reason: 'files_not_configured' } : undefined,
    );
    await show(made.s, made.lead);
    expect(words(attachments()?.querySelector('p'))).toBe(sentence);
    const button = attachments()?.querySelector('button');
    expect(Boolean(button)).toBe(again);
    if (!button) return;
    await press(button);
    expect(words(rows()[0])).toBe('a.pdf12 kBDownload');
    expect(made.s.count('files.info')).toBe(2);
  });

  it('says so when the files the message names are gone', async () => {
    const made = withFiles([pdf('a')]);
    (made.s.message(made.message) as { files: InboxFile[] }).files = [];
    await show(made.s, made.lead);
    expect(words(bubble())).toBe('This file is not there anymore.');
  });

  describe('when a colleague changes the files of the message', () => {
    const FIELD = fieldIdOf('inbox_message', 'attachments');
    /** The message holds `files` from now on, and the timeline is read again. */
    const change = async (s: StandIn, message: string, files: InboxFile[]) => {
      (s.message(message) as { files: InboxFile[] }).files = files;
      s.colleagueChanges(message, { [FIELD]: files.map((f) => f.id) });
      await tick(31_000);
    };

    it('leaves out one that was taken away, and asks for nothing', async () => {
      const { s, message } = await mount([pdf('a'), pdf('b')]);
      await change(s, message, [pdf('b')]);
      expect(rows().map(words)).toEqual(['b.pdf12 kBDownload']);
      expect(s.count('files.info')).toBe(1);
    });

    it('takes a picture that is drawn away with its address', async () => {
      const { s, message } = await mount([file('a'), pdf('b')]);
      await appear();
      expect(images()).toHaveLength(1);
      await change(s, message, [pdf('b')]);
      expect(host().innerHTML).not.toContain('files.example.test');
    });

    it('shows one that was added, after one more read', async () => {
      const { s, message } = await mount([pdf('a')]);
      await change(s, message, [pdf('a'), pdf('b')]);
      expect(rows().map(words)).toEqual(['a.pdf12 kBDownload', 'b.pdf12 kBDownload']);
      await tick(90_000);
      expect(s.count('files.info')).toBe(2);
    });

    it('says so when the one that was added cannot be read', async () => {
      const { s, message } = await mount([pdf('a')]);
      s.refuseNext('files.info', 'INTERNAL_SERVER_ERROR');
      await change(s, message, [pdf('a'), pdf('b')]);
      expect(rows().map(words)).toEqual(['a.pdf12 kBDownload']);
      const [again] = [...host().querySelectorAll('[data-slot="inbox-attachments"] button')].slice(
        -1,
      );
      expect(again?.textContent).toBe('Try again');
      await press(again as HTMLButtonElement);
      expect(rows()).toHaveLength(2);
      expect(attachments()?.textContent).not.toContain('Try again');
    });

    it('also while another lead was open', async () => {
      const { s, message, lead } = await mount([pdf('a')]);
      const { client } = mounted as MountedBlock;
      await mounted?.unmount();
      (s.message(message) as { files: InboxFile[] }).files = [pdf('b')];
      s.colleagueChanges(message, { [FIELD]: ['b'] });
      await show(s, lead, [], client);
      await flush();
      expect(rows().map(words)).toEqual(['b.pdf12 kBDownload']);
    });

    it('asks no second time for files that are not there', async () => {
      const made = withFiles([pdf('a'), pdf('b')]);
      (made.s.message(made.message) as { files: InboxFile[] }).files = [pdf('b')];
      await show(made.s, made.lead);
      await tick(65_000);
      expect(rows()).toHaveLength(1);
      expect(made.s.count('files.info')).toBe(1);
    });
  });
});
