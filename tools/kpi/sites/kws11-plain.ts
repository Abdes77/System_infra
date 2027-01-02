// KWS11 (./kws11.mjs): somebody without our script: pages, forms and buttons, as the HTML has them.
import { Window } from 'happy-dom';
import type { Device } from './kws11-browser.ts';
import type { What } from './kws11-plan.ts';

const PAGE = '/_s/c';
const HTML = { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' };
/** As long as it takes to read the page; the door wants two seconds. */
const READS = 3_000;

const parser = new new Window().DOMParser();
const read = (html: string) => parser.parseFromString(html, 'text/html');
type Read = ReturnType<typeof read>;

/** The fields a form sends when this button of it is pressed; null when no form has the button. */
export function fieldsOf(document: Read, button: string, boxes: readonly string[] = []) {
  const pressed = document.querySelector(`form button[value="${button}"]`);
  const form = pressed?.closest('form');
  if (!form) return null;
  const values = new URLSearchParams();
  for (const input of form.querySelectorAll('input')) {
    const [name, type] = [input.getAttribute('name') ?? '', input.getAttribute('type')];
    if (type === 'checkbox' && !boxes.includes(name)) continue;
    values.append(name, input.getAttribute('value') ?? '');
  }
  values.append('what', button);
  return values;
}

/** The form with the one button, by which the door asks whether it was meant. */
function confirming(document: Read): URLSearchParams | null {
  const form = [...document.querySelectorAll('form')].find((one) => {
    const button = one.querySelector('button');
    return one.querySelector('input[name="_ticket"]') !== null && !button?.getAttribute('value');
  });
  if (!form) return null;
  const values = new URLSearchParams();
  for (const input of form.querySelectorAll('input')) {
    values.append(input.getAttribute('name') ?? '', input.getAttribute('value') ?? '');
  }
  return values;
}

/** The button somebody presses for an answer, and the boxes ticked before. */
export const buttonOf = (what: What): [string, string[]] =>
  what === 'all' || what === 'none'
    ? [what, []]
    : ['chosen', { stats: ['stats'], ads: ['ads'], neither: [] }[what]];

/** Sends a form and follows where it leads; `again`: the page asks for the whole answer once more. */
export async function send(
  device: Device,
  body: URLSearchParams,
): Promise<
  | { end: 'saved' }
  | { end: 'later' }
  | { end: 'again'; page: Read }
  | { end: 'confirm'; body: URLSearchParams }
> {
  const response = await device.request(PAGE, { method: 'POST', headers: HTML, body });
  await device.pass(READS);
  if (response.status === 303) {
    const to = response.headers.get('location') ?? '';
    await device.request(to, { headers: HTML });
    return /[?&]said=saved/.test(to) ? { end: 'saved' } : { end: 'later' };
  }
  const page = read(await response.text());
  const next = confirming(page);
  if (next !== null) return { end: 'confirm', body: next };
  return page.querySelector('input[name="_ticket"]') ? { end: 'again', page } : { end: 'later' };
}

/** Opens the page with the answer and gives the form filled in, as it would be sent. */
export async function fill(device: Device, what: What): Promise<URLSearchParams> {
  const response = await device.request(PAGE, { headers: HTML });
  if (response.status !== 200) throw new Error(`${PAGE} gave ${response.status}`);
  await device.pass(READS);
  const body = fieldsOf(read(await response.text()), ...buttonOf(what));
  if (body === null) throw new Error(`${PAGE} has no button for ${what}`);
  return body;
}

/** Answers and presses every button the door puts in between; whether it was saved. */
export async function answer(device: Device, what: What): Promise<boolean> {
  let body = await fill(device, what);
  for (let presses = 0; presses < 6; presses += 1) {
    const sent = await send(device, body);
    if (sent.end === 'saved' || sent.end === 'later') return sent.end === 'saved';
    if (sent.end === 'confirm') body = sent.body;
    else {
      const next = fieldsOf(sent.page, ...buttonOf(what));
      if (next === null) return false;
      body = next;
    }
  }
  return false;
}
