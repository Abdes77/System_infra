// @vitest-environment node
// The start form: what it sends, judged by the server's own schema, and what it says of each field.
import { beforeEach, describe, expect, it } from 'vitest';
import { WidgetSessionBody } from '../../server/src/inbox/widget/contract.ts';
import { type Chat, createWorld, NAME, openChat, texts, type World } from './world.ts';

let world: World;
let chat: Chat;
beforeEach(async () => {
  world = createWorld();
  chat = openChat(world);
  await chat.toggle();
});

const sent = () => chat.of('session').map(({ body }) => body);

/** The body as the server stores it; the form sends nothing the server would have to change. */
function expectSent(profile: Record<string, string>): void {
  const body = { key: world.server.key, ...profile };
  expect(sent()).toEqual([body]);
  expect(WidgetSessionBody.parse(sent()[0])).toEqual(body);
}

describe('the start form', () => {
  it('has three fields with names, of which only the name is required', () => {
    const labels = chat.all('.form label').map((label) => ({
      text: label.textContent,
      field: label.getAttribute('for'),
    }));
    expect(labels).toEqual([
      { text: 'Name', field: 'name' },
      { text: 'E-mail (optional)', field: 'email' },
      { text: 'Phone (optional)', field: 'phone' },
    ]);
    const fields = chat.all('.form input') as unknown as HTMLInputElement[];
    expect(fields.map(({ id, type, required, value }) => ({ id, type, required, value }))).toEqual([
      { id: 'name', type: 'text', required: true, value: '' },
      { id: 'email', type: 'email', required: false, value: '' },
      { id: 'phone', type: 'tel', required: false, value: '' },
    ]);
    expect(fields.map((field) => field.getAttribute('autocomplete'))).toEqual([
      'name',
      'email',
      'tel',
    ]);
    expect(chat.get('.hint').textContent).toBe(texts.optional);
    expect(chat.errors()).toEqual([]);
  });

  it('untouched it asks for the name and calls nothing', async () => {
    await chat.press(texts.start);
    expect(chat.errors()).toEqual([texts.errors.name]);
    expect(chat.calls).toEqual([]);
    expect(chat.notice()).toBe('');
  });

  it('with the name alone nothing else is sent, not even as empty', async () => {
    chat.type('#name', NAME);
    chat.type('#email', '  ');
    await chat.press(texts.start);
    expectSent({ name: NAME });
  });

  it('with everything all of it is sent, as the server keeps it', async () => {
    chat.type('#name', `  ${NAME.replace(' ', '   ')} `);
    chat.type('#email', 'Nia@Example.com');
    chat.type('#phone', ' +1 (555) 0100 ');
    await chat.press(texts.start);
    expectSent({ name: NAME, email: 'nia@example.com', phone: '+1 (555) 0100' });
  });

  it.each([
    ['name', '   '],
    ['name', 'a'.repeat(81)],
    ['email', 'nia@example'],
    ['email', `${'a'.repeat(250)}@example.com`],
    ['phone', '1234'],
    ['phone', '1'.repeat(26)],
    ['phone', 'call me'],
  ] as const)('%s %j: said at that field alone, until it changes', async (name, value) => {
    chat.type('#name', NAME);
    chat.type(`#${name}`, value);
    await chat.press(texts.start);
    expect(chat.errors()).toEqual([texts.errors[name]]);
    // It stands right below its field.
    expect(chat.get(`#${name}`).nextElementSibling?.textContent).toBe(texts.errors[name]);
    expect(chat.calls).toEqual([]);
    expect(chat.notice()).toBe('');
    expect(chat.value(`#${name}`)).toBe(value);
    // The server would have refused it too.
    const body = { key: world.server.key, name: NAME, [name]: value };
    expect(WidgetSessionBody.safeParse(body).success).toBe(false);

    chat.type(`#${name}`, name === 'name' ? NAME : '');
    expect(chat.errors()).toEqual([]);
    await chat.press(texts.start);
    expectSent({ name: NAME });
  });

  it('is sent by the chat, never by the browser, which would leave the page', async () => {
    for (const selector of ['.form', '.composer']) {
      const event = new chat.window.Event('submit', { bubbles: true, cancelable: true });
      chat.get(selector).dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    }
    await world.settle();
    expect(chat.calls).toEqual([]);
  });

  it('80 characters are a name, an emoji counting once', async () => {
    const name = '👋'.repeat(80);
    chat.type('#name', name);
    await chat.press(texts.start);
    expectSent({ name });
  });
});
