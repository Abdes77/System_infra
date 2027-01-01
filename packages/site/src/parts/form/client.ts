// The form in the visitor's browser: it sends without leaving the page. Everything it shows is on
// the page already, unseen; it writes no text, no markup and no style of its own, and keeps nothing.
// Without it, and wherever it steps back, the browser sends the form as it always does.
import { type DoorAnswer, doorClient } from '../../client/ticket.ts';

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

export function form(section: HTMLElement): void {
  const element = section.querySelector('form');
  const { version, page } = section.ownerDocument.body.dataset;
  const sectionId = section.id.replace(/^s-/, '');
  // Without an address it is a preview; with a ticket it is the page that answers a sending.
  const action = element?.getAttribute('action');
  if (!element || !action || !version || !page || element.elements.namedItem('_ticket')) return;

  const button = element.querySelector('button');
  const thanks = section.querySelector<HTMLElement>('.thanks');
  if (!button || !thanks) return;
  const door = doorClient({
    action,
    door: 'form',
    place: { versionId: version, pageKey: page, sectionId },
    fetch: (input, init) => fetch(input, init),
  });
  let busy = false;

  const release = () => {
    busy = false;
    button.disabled = false;
  };
  const clear = () => {
    for (const one of element.querySelectorAll<HTMLElement>('[data-note],.wrong,[data-code]')) {
      one.hidden = true;
    }
    for (const one of element.querySelectorAll('[aria-invalid]')) {
      one.removeAttribute('aria-invalid');
      one.removeAttribute('aria-describedby');
    }
  };
  const say = (note: string) => {
    release();
    const shown = element.querySelector<HTMLElement>(`[data-note="${note}"]`);
    if (!shown) return;
    shown.hidden = false;
    shown.focus();
  };

  /** False when not one of the errors could be shown beside its field. */
  const showErrors = (errors: readonly { field: string; code: string }[]): boolean => {
    let first: Control | undefined;
    for (const { field, code } of errors) {
      const control = element.querySelector<Control>(`[id="f-${safe(sectionId)}-${safe(field)}"]`);
      const box = control?.parentElement?.querySelector<HTMLElement>('.wrong');
      const words = box?.querySelector<HTMLElement>(`[data-code="${safe(code)}"]`);
      if (!control || !box || !words) continue;
      box.hidden = false;
      words.hidden = false;
      control.setAttribute('aria-invalid', 'true');
      control.setAttribute('aria-describedby', box.id);
      first ??= control;
    }
    if (first === undefined) return false;
    release();
    first.focus();
    return true;
  };

  const show = async (answer: DoorAnswer): Promise<void> => {
    if (answer.state === 'plain') {
      // Nothing was stored: the door then asks on a page of its own.
      element.submit();
      return;
    }
    if (answer.state === 'refused') {
      say(
        answer.code === 'too_many'
          ? 'too_many'
          : answer.code === 'site_presentation_only'
            ? 'closed'
            : 'failed',
      );
      return;
    }
    const { response } = answer;
    if (response.status === 200) {
      element.hidden = true;
      thanks.hidden = false;
      thanks.tabIndex = -1;
      thanks.focus();
      return;
    }
    if (response.status === 422) {
      const { errors } = await response.json();
      if (!showErrors(errors)) say('failed');
      return;
    }
    // The route's own limit, without the door's header: the ticket stays for the same words.
    if (response.status === 429) return say('too_many');
    if (response.status === 403) {
      const { code } = await response.json();
      return say(code === 'site_presentation_only' ? 'closed' : 'failed');
    }
    // A 5xx says as little as no answer, and the door's client keeps the ticket for the same words.
    say(response.status >= 500 ? 'no_answer' : 'failed');
  };

  // Firefox keeps a button disabled over a reload and on the way back.
  button.disabled = false;
  element.addEventListener('focusin', () => door.touch(), { once: true });
  element.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    clear();
    const values = new URLSearchParams();
    for (const [name, value] of new FormData(element)) values.append(name, String(value));
    button.disabled = true;
    door
      .send(values)
      .then(show)
      .catch(() => say('no_answer'));
  });
  // A browser that comes back to this page from its memory shows it as it was left.
  section.ownerDocument.defaultView?.addEventListener('pageshow', (event) => {
    if (event.persisted && !element.hidden) release();
  });
}

/** What stands in a selector: the names of fields, codes and section ids have no other characters. */
const safe = (text: string): string => String(text).replace(/[^A-Za-z0-9_-]/g, '');
