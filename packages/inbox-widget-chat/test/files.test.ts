// @vitest-environment node
// One file in the chat: chosen or pasted, refused at once or sent, and what a visitor is told when it
// did not arrive or nobody can know.
import type { HTMLElement, HTMLInputElement } from 'happy-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { FILE_TYPES, MAX_FILE_BYTES } from '../../inbox-widget-client/src/index.ts';
import {
  type Chat,
  createWorld,
  NAME,
  openChat,
  SECOND,
  sentTo,
  storeAll,
  texts,
  type World,
} from './world.ts';

let world: World;
beforeEach(() => {
  world = createWorld();
});

async function talking(options?: Parameters<typeof openChat>[1]): Promise<Chat> {
  const chat = openChat(world, options);
  await chat.begin();
  return chat;
}

const input = (chat: Chat) => chat.get('input[type="file"]') as unknown as HTMLInputElement;
const fileOf = (chat: Chat, name: string, content = 'the bytes', type = '') =>
  new chat.window.File([content], name, { type });

/** What the picker does once a file was chosen in it. */
async function pick(chat: Chat, ...files: ReturnType<typeof fileOf>[]) {
  Object.defineProperty(input(chat), 'files', { configurable: true, value: files });
  input(chat).dispatchEvent(new chat.window.Event('change'));
  await world.settle();
}

/** A paste in the message field; true when the browser would not paste any more. */
async function paste(chat: Chat, files: ReturnType<typeof fileOf>[], text = '') {
  const event = new chat.window.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: { files, getData: (kind: string) => (kind === 'text/plain' ? text : '') },
  });
  chat.get('textarea').dispatchEvent(event);
  await world.settle();
  return event.defaultPrevented;
}

/** The line above the field: what was refused, or a word about the file. */
const NOTE = '.composer > .state, .composer > .error:not(#message-error)';
const note = (chat: Chat) => (chat.shown(NOTE) ? chat.get(NOTE).textContent : '');
/** The file that waits above the field: its name, size and button. */
const chosen = (chat: Chat) =>
  chat.shown('.composer > .head') ? (chat.get('.composer > .head').textContent ?? '') : '';
const focused = (chat: Chat) => chat.root.activeElement;
const field = (chat: Chat) => chat.get('textarea');

/** The messages as a visitor reads them: the file, the words and what stands below. */
const rows = (chat: Chat) =>
  chat
    .all('.message')
    .map((row) =>
      [
        row.querySelector('.file')?.textContent ?? '',
        row.querySelector('.text')?.textContent ?? '',
        row.querySelector('.state')?.firstChild?.textContent ?? '',
      ].join('|'),
    );
const buttons = (chat: Chat) => chat.all('.message button').map((b) => b.textContent);

const puts = (chat: Chat) => chat.puts.length;
const uploadsStarted = () => world.server.uploads().length;
/** How often the screen reader was given this line. */
const told = (chat: Chat, line: string) => chat.log().filter((each) => each === line).length;
const line = (name: string, what: string) => `${name}: ${what}`;

/** Holds every `PUT` until it is let go, or fails it. */
function holdPuts(chat: Chat) {
  const held: ((fail?: boolean) => void)[] = [];
  chat.wire.put = async (go) => {
    const fail = await new Promise<boolean | undefined>((resolve) => held.push(resolve));
    if (fail) throw new TypeError('Failed to fetch');
    return go();
  };
  return held;
}
const failPuts = (chat: Chat) => {
  chat.wire.put = async () => {
    throw new TypeError('Failed to fetch');
  };
};
const healPuts = (chat: Chat) => {
  chat.wire.put = (go) => go();
};

async function send(chat: Chat) {
  await chat.press(texts.send);
}

describe('choosing', () => {
  it('a button with a name opens the picker, which takes what the server takes', async () => {
    const chat = await talking();
    const button = chat.button(texts.addFile);
    expect(button.getAttribute('type')).toBe('button');
    let opened = 0;
    input(chat).click = () => void opened++;
    button.click();
    expect(opened).toBe(1);
    const accept = Object.values(FILE_TYPES)
      .flat()
      .map((extension) => `.${extension}`);
    expect(input(chat).accept.split(',')).toEqual(accept);
    expect(input(chat).multiple).toBe(false);
    // Not a stop of its own for the keyboard, and not seen.
    expect(chat.shown('input[type="file"]')).toBe(false);
  });

  it('a chosen file stands above the field with its size, and nothing is called', async () => {
    const chat = await talking();
    const calls = chat.calls.length;
    const emptied: string[] = [];
    Object.defineProperty(input(chat), 'value', { set: (value: string) => emptied.push(value) });
    await pick(chat, fileOf(chat, 'offer.pdf', 'x'.repeat(3000)));
    expect(chosen(chat)).toBe(`offer.pdf3 KB${texts.remove}`);
    expect(chat.log()).toEqual([`offer.pdf: ${texts.added} `]);
    expect(focused(chat)).toBe(field(chat));
    expect(chat.calls).toHaveLength(calls);
    expect(uploadsStarted()).toBe(0);
    // The picker forgets it, so that the same one can be chosen again.
    expect(emptied).toEqual(['']);
  });

  it('the focus is in the field again after the picker was closed without a file', async () => {
    const chat = await talking();
    chat.button(texts.addFile).focus();
    input(chat).dispatchEvent(new chat.window.Event('cancel'));
    expect(focused(chat)).toBe(field(chat));
    expect(chat.shown('.panel')).toBe(true);
    chat.button(texts.addFile).focus();
    await pick(chat);
    expect(focused(chat)).toBe(field(chat));
    expect(chosen(chat)).toBe('');
    expect(chat.log()).toEqual([]);
  });

  it('"Remove" takes it away; nothing of it is sent', async () => {
    const chat = await talking();
    await pick(chat, fileOf(chat, 'a.txt'));
    await chat.press(texts.remove);
    expect(chosen(chat)).toBe('');
    expect(focused(chat)).toBe(field(chat));
    await chat.write('only words');
    expect(rows(chat)).toEqual(['|only words|']);
    expect(uploadsStarted()).toBe(0);
  });

  it('a second file takes the place of the first after a word', async () => {
    const chat = await talking();
    await pick(chat, fileOf(chat, 'first.txt'));
    expect(note(chat)).toBe('');
    await pick(chat, fileOf(chat, 'second.txt'));
    expect(chosen(chat)).toContain('second.txt');
    expect(chosen(chat)).not.toContain('first.txt');
    expect(note(chat)).toBe(texts.replaced);
    expect(told(chat, `second.txt: ${texts.added} ${texts.replaced}`)).toBe(1);
    await send(chat);
    expect(note(chat)).toBe('');
    expect(rows(chat)).toEqual(['second.txt||']);
    expect(uploadsStarted()).toBe(1);
  });

  it.each([
    ['type', 'setup.exe', 'x'],
    ['type', 'README', 'x'],
    ['type', '.pdf', 'x'],
    // What the server would keep of it is `pdf`, a name without an ending.
    ['type', '..pdf', 'x'],
    ['type', 'a.pdf.exe', 'x'],
    ['empty', 'a.txt', ''],
  ] as const)('refused at once (%s): %s', async (problem, name, content) => {
    const chat = await talking();
    const calls = chat.calls.length;
    await pick(chat, fileOf(chat, name, content));
    expect(note(chat)).toBe(texts.files[problem]);
    expect(chat.get(NOTE).className).toBe('error');
    expect(chosen(chat)).toBe('');
    expect(chat.log()).toEqual([texts.files[problem]]);
    expect(chat.said()).toBe('');
    expect(focused(chat)).toBe(field(chat));
    expect(chat.calls).toHaveLength(calls);
    expect(rows(chat)).toEqual([]);
  });

  it('too large: one byte over 25 MB; 25 MB itself is taken', async () => {
    const chat = await talking();
    const sized = (size: number) => {
      const file = fileOf(chat, 'a.zip');
      Object.defineProperty(file, 'size', { value: size });
      return file;
    };
    await pick(chat, sized(MAX_FILE_BYTES + 1));
    expect(note(chat)).toBe(texts.files.size);
    expect(chosen(chat)).toBe('');
    await pick(chat, sized(MAX_FILE_BYTES));
    expect(note(chat)).toBe('');
    expect(chosen(chat)).toContain('a.zip25600 KB');
  });

  it('a refused file leaves the one chosen before, and the next good one clears the word', async () => {
    const chat = await talking();
    await pick(chat, fileOf(chat, 'good.txt'));
    await pick(chat, fileOf(chat, 'bad.exe'));
    expect(chosen(chat)).toContain('good.txt');
    expect(note(chat)).toBe(texts.files.type);
    await chat.press(texts.remove);
    expect(note(chat)).toBe('');
  });

  it('what was said of a refused file goes with the next message, also one of words alone', async () => {
    const chat = await talking();
    await pick(chat, fileOf(chat, 'bad.exe'));
    expect(note(chat)).toBe(texts.files.type);
    await chat.write('only words');
    expect(rows(chat)).toEqual(['|only words|']);
    expect(note(chat)).toBe('');
  });

  it.each([
    ['REPORT.PDF ', 'application/pdf'],
    ['archive.zip', 'application/x-zip-compressed'],
    ['table.csv', 'application/vnd.ms-excel'],
    ['notes.md', 'text/markdown'],
    ['turned.pdf\u202E', ''],
  ])('%s goes, whatever the browser calls its type (%s)', async (name, type) => {
    const chat = await talking();
    await pick(chat, fileOf(chat, name, 'x', type));
    await send(chat);
    expect(note(chat)).toBe('');
    expect(sentTo(world)).toHaveLength(1);
  });
});

describe('pasting', () => {
  it('a picture without a name gets one; the browser pastes nothing', async () => {
    const chat = await talking();
    expect(await paste(chat, [fileOf(chat, '', 'png bytes', 'image/png')])).toBe(true);
    expect(chosen(chat)).toContain('picture.png');
    await send(chat);
    expect(rows(chat)).toEqual(['picture.png||']);
    expect(world.server.uploads()).toMatchObject([{ name: 'picture.png', stored: true }]);
  });

  it('a kind that is not taken is refused like a chosen one', async () => {
    const chat = await talking();
    await paste(chat, [fileOf(chat, '', 'bytes', 'image/bmp')]);
    expect(note(chat)).toBe(texts.files.type);
    expect(chosen(chat)).toBe('');
  });

  it('words are pasted as ever, also with a picture of them beside', async () => {
    const chat = await talking();
    expect(await paste(chat, [], 'hello')).toBe(false);
    expect(await paste(chat, [fileOf(chat, 'image.png', 'x', 'image/png')], 'A1\tB1')).toBe(false);
    expect(chosen(chat)).toBe('');
    // A copied file may come with its own name as words.
    expect(await paste(chat, [fileOf(chat, 'a.txt')], 'a.txt')).toBe(true);
    expect(chosen(chat)).toContain('a.txt');
  });
});

describe('sending', () => {
  it('by the button: "sending" with "Cancel", then the name; each told once', async () => {
    const chat = await talking();
    const held = holdPuts(chat);
    await pick(chat, fileOf(chat, 'a.txt'));
    await send(chat);
    expect(chosen(chat)).toBe('');
    expect(rows(chat)).toEqual([`a.txt||${texts.sending}`]);
    expect(buttons(chat)).toEqual([texts.cancel]);
    expect(told(chat, line('a.txt', texts.sending))).toBe(1);
    expect(told(chat, line('a.txt', texts.sent))).toBe(0);
    held[0]?.();
    await world.settle();
    expect(rows(chat)).toEqual(['a.txt||']);
    expect(buttons(chat)).toEqual([]);
    await storeAll(world);
    await world.advance(10 * SECOND);
    expect(rows(chat)).toEqual(['a.txt||']);
    expect(chat.log()).toEqual([
      `a.txt: ${texts.added} `,
      line('a.txt', texts.sending),
      line('a.txt', texts.sent),
    ]);
    expect(chat.said()).toBe('');
  });

  it('by Enter, with words: one message with both', async () => {
    const chat = await talking();
    await pick(chat, fileOf(chat, 'a.txt'));
    chat.type('textarea', 'look at this');
    expect(await chat.key()).toBe(true);
    expect(chat.value('textarea')).toBe('');
    expect(rows(chat)).toEqual(['a.txt|look at this|']);
    expect(sentTo(world).map(({ body }) => body)).toEqual(['look at this']);
    expect(uploadsStarted()).toBe(1);
    // It is gone from the composer: the next Enter sends words alone.
    await chat.write('more');
    expect(uploadsStarted()).toBe(1);
  });

  it('texts go on meanwhile, and arrive first', async () => {
    const chat = await talking();
    const held = holdPuts(chat);
    await pick(chat, fileOf(chat, 'a.txt'));
    await send(chat);
    await chat.write('meanwhile');
    expect(rows(chat)).toEqual([`a.txt||${texts.sending}`, '|meanwhile|']);
    held[0]?.();
    await world.settle();
    expect(sentTo(world).map(({ body }) => body)).toEqual(['meanwhile', '']);
  });

  it('the list may show it before its message was answered: then it gets its name', async () => {
    const chat = await talking();
    let answer = () => {};
    chat.wire.via = async (kind, go, body) => {
      const given = await go();
      if (kind === 'post' && body && 'fileId' in body) {
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
      }
      return given;
    };
    await pick(chat, fileOf(chat, 'a.txt'));
    await send(chat);
    await storeAll(world);
    await world.advance(5 * SECOND);
    expect(rows(chat)).toContain(`|${texts.fileSent}|`);
    answer();
    await world.settle();
    expect(rows(chat)).toEqual(['a.txt||']);
  });

  it('not while a wait is counted down: the file and the words stay', async () => {
    const chat = await talking();
    chat.wire.via = async (kind, go) =>
      kind === 'post'
        ? new Response('{"error":"rate_limited"}', {
            status: 429,
            headers: { 'retry-after': '60' },
          })
        : go();
    await chat.write('one');
    await pick(chat, fileOf(chat, 'a.txt'));
    chat.type('textarea', 'two');
    await chat.key();
    expect(chosen(chat)).toContain('a.txt');
    expect(chat.value('textarea')).toBe('two');
    expect(uploadsStarted()).toBe(0);
  });

  it('a start that is one too many: the wait is counted, the file waits to be tried', async () => {
    const chat = await talking();
    chat.wire.via = async (_kind, go, body) =>
      body && 'uploadStart' in body
        ? new Response('{"error":"rate_limited"}', {
            status: 429,
            headers: { 'retry-after': '60' },
          })
        : go();
    await pick(chat, fileOf(chat, 'a.txt'));
    await send(chat);
    expect(chat.notice()).toBe(texts.wait.replace('{time}', '1:00'));
    expect(rows(chat)).toEqual([`a.txt||${texts.fileFailed}`]);
    expect(chat.button(texts.again).disabled).toBe(true);
  });
});

describe('cancel', () => {
  it('on its way: the file is gone, nothing is sent, and it is not said to have failed', async () => {
    const chat = await talking();
    const held = holdPuts(chat);
    await pick(chat, fileOf(chat, 'a.txt'));
    await send(chat);
    const cancel = chat.button(texts.cancel);
    cancel.focus();
    cancel.click();
    await world.settle();
    expect(rows(chat)).toEqual([]);
    expect(focused(chat)).toBe(field(chat));
    expect(told(chat, line('a.txt', texts.fileFailed))).toBe(0);
    expect(chosen(chat)).toBe('');
    held[0]?.();
    await world.settle();
    expect(sentTo(world)).toEqual([]);
    expect(rows(chat)).toEqual([]);
    expect(chat.log()).toHaveLength(2);
  });

  it('a file that waits for the one before: it alone is gone', async () => {
    const chat = await talking();
    const held = holdPuts(chat);
    await pick(chat, fileOf(chat, 'a.txt'));
    await send(chat);
    await pick(chat, fileOf(chat, 'b.txt'));
    await send(chat);
    chat.all('.message button')[1]?.click();
    await world.settle();
    expect(rows(chat)).toEqual([`a.txt||${texts.sending}`]);
    held[0]?.();
    await world.settle();
    expect(rows(chat)).toEqual(['a.txt||']);
    expect(uploadsStarted()).toBe(1);
  });

  it('once its message is under way it goes on, and is told as sent', async () => {
    const chat = await talking();
    let go = () => {};
    chat.wire.via = async (kind, call) => {
      if (kind === 'post' && uploadsStarted() > 0 && puts(chat) > 0) {
        await new Promise<void>((resolve) => {
          go = resolve;
        });
      }
      return call();
    };
    await pick(chat, fileOf(chat, 'a.txt'));
    await send(chat);
    await chat.press(texts.cancel);
    expect(rows(chat)).toEqual([`a.txt||${texts.sending}`]);
    go();
    await world.settle();
    expect(rows(chat)).toEqual(['a.txt||']);
    expect(told(chat, line('a.txt', texts.sent))).toBe(1);
  });
});

describe('it did not arrive', () => {
  it('a failed upload: "Try again" and "Discard"; told once, then sent', async () => {
    const chat = await talking();
    failPuts(chat);
    await pick(chat, fileOf(chat, 'a.txt'));
    await send(chat);
    expect(rows(chat)).toEqual([`a.txt||${texts.fileFailed}`]);
    expect(buttons(chat)).toEqual([texts.again, texts.discard]);
    expect(told(chat, line('a.txt', texts.fileFailed))).toBe(1);
    // Not said a second time as a message that was not sent.
    expect(chat.said()).toBe('');
    await world.advance(30 * SECOND);
    expect(told(chat, line('a.txt', texts.fileFailed))).toBe(1);

    healPuts(chat);
    await chat.press(texts.again, '.message');
    expect(rows(chat)).toEqual(['a.txt||']);
    expect(told(chat, line('a.txt', texts.sending))).toBe(2);
    expect(told(chat, line('a.txt', texts.sent))).toBe(1);
    expect(sentTo(world)).toHaveLength(1);
  });

  it('that failed again is told again, once', async () => {
    const chat = await talking();
    failPuts(chat);
    await pick(chat, fileOf(chat, 'a.txt'));
    await send(chat);
    await chat.press(texts.again, '.message');
    expect(rows(chat)).toEqual([`a.txt||${texts.fileFailed}`]);
    expect(told(chat, line('a.txt', texts.fileFailed))).toBe(2);
  });

  it.each(['uploadStart', 'fileId'])(
    'a refusal of the server (%s) is that one text',
    async (at) => {
      const chat = await talking();
      chat.wire.via = async (_kind, go, body) =>
        body && at in body ? new Response('{}', { status: 401 }) : go();
      await pick(chat, fileOf(chat, 'a.txt'));
      await send(chat);
      expect(rows(chat)).toEqual([`a.txt||${texts.fileFailed}`]);
      expect(buttons(chat)).toEqual([texts.again, texts.discard]);
      expect(told(chat, line('a.txt', texts.fileFailed))).toBe(1);
    },
  );

  it('"Discard" takes it away, and the focus stays in the chat', async () => {
    const chat = await talking();
    failPuts(chat);
    await pick(chat, fileOf(chat, 'a.txt'));
    await send(chat);
    const discard = chat.button(texts.discard);
    discard.focus();
    discard.click();
    await world.settle();
    expect(rows(chat)).toEqual([]);
    expect(focused(chat)).toBe(field(chat));
    expect(chosen(chat)).toBe('');
  });

  it('while the panel is closed: nothing is told then, and it is when the panel opens', async () => {
    const chat = await talking();
    const held = holdPuts(chat);
    await pick(chat, fileOf(chat, 'a.txt'));
    await send(chat);
    await chat.toggle();
    held[0]?.(true);
    await world.settle();
    expect(rows(chat)).toEqual([`a.txt||${texts.fileFailed}`]);
    expect(chat.log()).toEqual([]);
    await chat.toggle();
    expect(chat.log()).toEqual([line('a.txt', texts.fileFailed)]);
    await world.advance(30 * SECOND);
    expect(chat.log()).toHaveLength(1);
    // As with a text that was not sent: again at each opening, for as long as it stands there.
    await chat.toggle();
    expect(chat.log()).toEqual([]);
    await chat.toggle();
    expect(chat.log()).toEqual([line('a.txt', texts.fileFailed)]);
    await chat.press(texts.discard);
    await chat.toggle();
    await chat.toggle();
    expect(chat.log()).toEqual([]);
  });

  it('while the panel is closed, a file on its way or sent is no failure when it opens', async () => {
    const chat = await talking();
    await chat.write('Hello');
    const held = holdPuts(chat);
    await pick(chat, fileOf(chat, 'a.txt'));
    await send(chat);
    await chat.toggle();
    await chat.toggle();
    expect(chat.log()).toEqual([]);
    await chat.toggle();
    held[0]?.(false);
    await world.settle();
    await chat.toggle();
    expect(rows(chat)).toEqual(['|Hello|', 'a.txt||']);
    expect(chat.log()).toEqual([]);
  });
});

describe('nobody can know', () => {
  it('no answer to its message: said once, with "Discard" alone', async () => {
    const chat = await talking();
    chat.wire.via = async (_kind, go, body) => {
      const given = await go();
      if (body && 'fileId' in body) throw new TypeError('Failed to fetch');
      return given;
    };
    await pick(chat, fileOf(chat, 'a.txt'));
    await send(chat);
    await storeAll(world);
    await world.advance(10 * SECOND);
    expect(rows(chat)).toContain(`a.txt||${texts.unknown}`);
    expect(buttons(chat)).toEqual([texts.discard]);
    expect(() => chat.button(texts.again)).toThrow('0 buttons');
    expect(told(chat, line('a.txt', texts.unknown))).toBe(1);
    expect(told(chat, line('a.txt', texts.fileFailed))).toBe(0);
    expect(chat.said()).toBe('');
    // Closed and opened again: also this is said again.
    await chat.toggle();
    await chat.toggle();
    expect(chat.log()).toEqual([line('a.txt', texts.unknown)]);
    await chat.press(texts.discard);
    expect(rows(chat)).toEqual([`|${texts.fileSent}|`]);
  });
});

describe('the fourth file', () => {
  /** Three uploads begun and not sent. */
  async function three(chat: Chat) {
    failPuts(chat);
    for (const name of ['a.txt', 'b.txt', 'c.txt']) {
      await pick(chat, fileOf(chat, name));
      await send(chat);
    }
    expect(uploadsStarted()).toBe(3);
  }

  it('is not begun: said once, without a call, and the words come back', async () => {
    const chat = await talking();
    await three(chat);
    await pick(chat, fileOf(chat, 'd.txt'));
    chat.type('textarea', 'and this one');
    const calls = chat.calls.length;
    const before = puts(chat);
    await send(chat);
    expect(note(chat)).toBe(texts.files.many);
    expect(told(chat, texts.files.many)).toBe(1);
    expect(told(chat, line('d.txt', texts.fileFailed))).toBe(0);
    expect(rows(chat)).toHaveLength(3);
    expect(chat.value('textarea')).toBe('and this one');
    expect(chosen(chat)).toBe('');
    expect(chat.calls).toHaveLength(calls);
    expect(puts(chat)).toBe(before);
    // One of the three can still be sent, and makes room.
    healPuts(chat);
    chat.all('.message button')[0]?.click();
    await world.settle();
    expect(sentTo(world)).toHaveLength(1);
    // So it is no longer said that none can be sent.
    expect(note(chat)).toBe('');
    await pick(chat, fileOf(chat, 'd.txt'));
    await send(chat);
    expect(uploadsStarted()).toBe(4);
    expect(sentTo(world)).toHaveLength(2);
  });

  it('refused when its turn comes: its words stand before what was typed meanwhile', async () => {
    const chat = await talking();
    failPuts(chat);
    for (const name of ['a.txt', 'b.txt']) {
      await pick(chat, fileOf(chat, name));
      await send(chat);
    }
    const held = holdPuts(chat);
    await pick(chat, fileOf(chat, 'c.txt'));
    await send(chat);
    await pick(chat, fileOf(chat, 'd.txt'));
    chat.type('textarea', 'the words of d');
    await send(chat);
    chat.type('textarea', 'typed later');
    await pick(chat, fileOf(chat, 'e.txt'));
    held[0]?.(true);
    await world.settle();
    expect(chat.value('textarea')).toBe('the words of d\ntyped later');
    expect(rows(chat)).toHaveLength(3);
    // What was chosen meanwhile is not thrown out.
    expect(chosen(chat)).toContain('e.txt');
    expect(told(chat, texts.files.many)).toBe(1);
  });

  it('refused while the panel is closed: it is told when the panel opens', async () => {
    const chat = await talking();
    failPuts(chat);
    for (const name of ['a.txt', 'b.txt']) {
      await pick(chat, fileOf(chat, name));
      await send(chat);
    }
    const held = holdPuts(chat);
    await pick(chat, fileOf(chat, 'c.txt'));
    await send(chat);
    await pick(chat, fileOf(chat, 'd.txt'));
    await send(chat);
    await chat.toggle();
    held[0]?.(true);
    await world.settle();
    expect(chat.log()).toEqual([]);
    await chat.toggle();
    expect(note(chat)).toBe(texts.files.many);
    expect(told(chat, texts.files.many)).toBe(1);
    expect(told(chat, line('c.txt', texts.fileFailed))).toBe(1);
    expect(told(chat, line('d.txt', texts.fileFailed))).toBe(0);
    // Once it has gone, it is told no more; neither is a good word about a file.
    await pick(chat, fileOf(chat, 'e.txt'));
    await pick(chat, fileOf(chat, 'f.txt'));
    expect(note(chat)).toBe(texts.replaced);
    await chat.toggle();
    await chat.toggle();
    expect(told(chat, texts.files.many)).toBe(0);
    expect(told(chat, texts.replaced)).toBe(0);
  });

  it('a retry that would need a fourth place says so and stays', async () => {
    const chat = await talking();
    chat.wire.via = async (_kind, go, body) => {
      if (body && 'uploadStart' in body) throw new TypeError('Failed to fetch');
      return go();
    };
    await pick(chat, fileOf(chat, 'first.txt'));
    await send(chat);
    chat.wire.via = (_kind, go) => go();
    await three(chat);
    chat.all('.message button')[0]?.click();
    await world.settle();
    expect(rows(chat)[0]).toBe(`first.txt||${texts.fileFailed}`);
    expect(rows(chat)).toHaveLength(4);
    expect(note(chat)).toBe(texts.files.many);
    expect(told(chat, texts.files.many)).toBe(1);
  });
});

describe('refused by the client before any call', () => {
  it('a name over its length: the file and the words come back', async () => {
    const chat = await talking();
    const name = `${'n'.repeat(1030)}.txt`;
    await pick(chat, fileOf(chat, name));
    chat.type('textarea', 'words');
    const calls = chat.calls.length;
    await send(chat);
    expect(note(chat)).toBe(texts.files.name);
    expect(told(chat, texts.files.name)).toBe(1);
    expect(chat.value('textarea')).toBe('words');
    expect(chosen(chat)).toContain('.txt');
    expect(rows(chat)).toEqual([]);
    expect(chat.calls).toHaveLength(calls);
  });

  it('a page that cannot send files says so', async () => {
    const chat = await talking({ noUpload: true });
    await pick(chat, fileOf(chat, 'a.txt'));
    await send(chat);
    expect(note(chat)).toBe(texts.files.page);
    expect(chosen(chat)).toContain('a.txt');
    expect(rows(chat)).toEqual([]);
  });

  it('a text that is too long: both stay, and the field says why', async () => {
    const chat = await talking();
    await pick(chat, fileOf(chat, 'a.txt'));
    chat.type('textarea', 'a'.repeat(2001));
    await chat.key();
    expect(chat.errors()).toEqual([texts.errors.text]);
    expect(chat.value('textarea')).toBe('a'.repeat(2001));
    expect(chosen(chat)).toContain('a.txt');
    expect(uploadsStarted()).toBe(0);
  });
});

describe('after a reload', () => {
  it('a file of earlier is "File sent", one of the team "The team sent a file"', async () => {
    const first = await talking();
    await pick(first, fileOf(first, 'a.txt'));
    await send(first);
    const id = await storeAll(world);
    await world.server.reply(id, '', 'member', 'sent');
    await world.advance(5 * SECOND);
    // Heard as it came, without a name of who it was said twice.
    expect(told(first, texts.teamFile)).toBe(1);
    first.client.stop();

    const chat = openChat(world, { storage: first.storage });
    await world.settle();
    await chat.toggle();
    expect(rows(chat)).toEqual([`|${texts.fileSent}|`, `|${texts.teamFile}|`]);
    expect(chat.all('.message .file')).toEqual([]);
  });
});

/** A drag over the panel or a drop on it. */
function drag(chat: Chat, type: string, types: string[], on: HTMLElement) {
  const event = new chat.window.Event(type, { bubbles: true, composed: true, cancelable: true });
  const dataTransfer = { types, dropEffect: 'copy' };
  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
  on.dispatchEvent(event);
  return { prevented: event.defaultPrevented, effect: dataTransfer.dropEffect };
}

describe('a file dropped on the panel', () => {
  it.each(['dragover', 'drop'])(
    '%s: the browser does not open it, and it is not taken',
    async (t) => {
      const chat = await talking();
      let heard = 0;
      chat.document.addEventListener(t, () => heard++);
      expect(drag(chat, t, ['Files'], field(chat))).toEqual({ prevented: true, effect: 'none' });
      expect(heard).toBe(0);
      expect(chosen(chat)).toBe('');
      // Words that are dragged into the field are the browser's to drop.
      expect(drag(chat, t, ['text/plain'], field(chat))).toEqual({
        prevented: false,
        effect: 'copy',
      });
    },
  );
});

describe('names', () => {
  const LONG = `${'long name '.repeat(30)}.pdf`;
  const HOSTILE = 'invoice \u202Egnp\u2066.exe\u200F.png';

  it('a long one is cut in the middle for the eye and whole for a screen reader', async () => {
    const chat = await talking();
    await pick(chat, fileOf(chat, LONG));
    const check = (within: string) => {
      const [seen, whole] = chat.all(`${within} bdi`);
      expect(seen?.textContent).toBe(`${LONG.slice(0, 18)}…${LONG.slice(-12)}`);
      expect(seen?.getAttribute('aria-hidden')).toBe('true');
      expect(whole?.textContent).toBe(LONG);
      expect(whole?.className).toBe('sr');
    };
    check('.composer > .head');
    await send(chat);
    check('.message');
  });

  it('a line separator in it does not keep it from being cut', async () => {
    const chat = await talking();
    await pick(chat, fileOf(chat, LONG.replace(' name', '\u2028name')));
    expect([...(chat.all('.composer > .head bdi')[0]?.textContent ?? '')]).toHaveLength(31);
  });

  it('a short one stands once', async () => {
    const chat = await talking();
    await pick(chat, fileOf(chat, `${'a'.repeat(26)}.txt`));
    expect(chat.all('bdi')).toHaveLength(1);
    expect(chat.all('bdi')[0]?.getAttribute('aria-hidden')).toBeNull();
  });

  it('marks that turn the writing are left out, and the name is in a box of its own', async () => {
    const chat = await talking();
    await pick(chat, fileOf(chat, HOSTILE));
    const [name] = chat.all('.composer > .head bdi');
    expect(name?.textContent).toBe('invoice gnp.exe.png');
    expect(name?.tagName).toBe('BDI');
    expect(name?.getAttribute('dir')).toBe('auto');
    expect(name?.childNodes).toHaveLength(1);
  });

  it('markup in a name stays text', async () => {
    const chat = await talking();
    await pick(chat, fileOf(chat, '<img src=x>.txt'));
    await send(chat);
    expect(chat.all('img')).toEqual([]);
    expect(rows(chat)).toEqual(['<img src=x>.txt||']);
  });
});

describe('the whole way by keyboard', () => {
  it('every step is a button or the field, and Tab goes through them in order', async () => {
    const chat = await talking({ phone: true });
    await pick(chat, fileOf(chat, 'a.txt'));
    const order = () =>
      chat
        .all('.composer button, .composer textarea, .composer input')
        .filter((each) => each.closest('[hidden]') === null)
        .map((each) => each.getAttribute('aria-label') ?? each.textContent);
    expect(order()).toEqual([texts.remove, texts.write, texts.addFile, texts.send]);
    for (const each of chat.all('.composer button')) {
      expect(each.getAttribute('tabindex')).toBeNull();
    }
    // The last stop of the panel is "Send": from it Tab goes round, past the hidden file input.
    chat.button(texts.send).focus();
    expect(chat.pressKey('Tab')).toBe(true);
    expect(focused(chat)).toBe(chat.button(texts.close));
    expect(chat.pressKey('Tab', { shiftKey: true })).toBe(true);
    expect(focused(chat)).toBe(chat.button(texts.send));
  });

  it('a name of another chat stays out', async () => {
    const chat = openChat(world);
    await chat.toggle();
    chat.type('#name', NAME);
    await chat.press(texts.start);
    expect(chosen(chat)).toBe('');
    expect(note(chat)).toBe('');
  });
});
