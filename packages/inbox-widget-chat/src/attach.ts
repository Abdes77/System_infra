// One file beside the next message: chosen with the button or pasted, checked at once, and shown
// above the field until it goes with the text or is removed. Nothing of it is read here, and no
// preview or address of it is made. Dropping a file is not offered.

import {
  FILE_TYPES,
  MAX_FILE_BYTES,
  typeOf,
  UNSAFE_CHARS,
  type WidgetFile,
} from '@erp/inbox-widget-client';
import { add, addButton, addIcon, type ChatTexts } from './dom.ts';

/**
 * A file's name as text, in a box of its own direction. The marks that turn the writing are left
 * out, so that "gnp.exe" cannot pose as "exe.png". Of a long name the two ends are seen, and a
 * screen reader gets the whole.
 */
export function addName(parent: Node, name: string): void {
  const whole = name.replace(UNSAFE_CHARS, '');
  const cut = whole.replace(/^(.{18}).+(.{12})$/su, '$1…$2');
  const seen = add(parent, 'bdi', 'file', cut);
  if (cut === whole) return;
  seen.setAttribute('aria-hidden', `${true}`);
  add(parent, 'bdi', 'sr', whole);
}

/**
 * `panel` takes dropped files away from the browser, `composer` gets the lines above the field and
 * `row` the button beside it. `say` tells a screen reader, once.
 */
export function createAttach(
  panel: HTMLElement,
  composer: HTMLElement,
  row: HTMLElement,
  field: HTMLTextAreaElement,
  texts: ChatTexts,
  say: (line: string) => void,
) {
  const note = add(composer, 'p', '');
  const chosen = add(composer, 'p', 'head');
  composer.prepend(note, chosen);
  let file: WidgetFile | null = null;

  const tell = (text: string, wrong?: boolean): void => {
    note.className = wrong ? 'error' : 'state';
    note.textContent = text;
    note.hidden = !text;
  };

  /** The file beside the next message, or none; what was said of the one before goes. */
  const put = (next: WidgetFile | null): void => {
    file = next;
    tell('');
    chosen.textContent = '';
    chosen.hidden = !next;
    if (!next) return;
    addName(chosen, next.name);
    add(chosen, 'span', '', `${Math.ceil(next.size / 1024)} ${texts.kb}`);
    addButton(chosen, 'link', texts.remove, () => {
      put(null);
      field.focus();
    });
  };

  // Both lines are empty and out of sight at first.
  put(null);

  const again = (): void => {
    if (note.className === 'error') say(note.textContent as string);
  };
  const fault = (problem: keyof ChatTexts['files']): void => {
    tell(texts.files[problem], true);
    again();
  };

  // Every refusal of the server is unreadable, so what can be seen here is said here, at once.
  const choose = (given: File): void => {
    // Some browsers give a pasted picture no name; of a kind that is not taken it is refused below.
    const name = given.name || `picture.${FILE_TYPES[given.type]?.[0]}`;
    // A refused file leaves the one chosen before.
    if (!typeOf(name)) fault('type');
    else if (!given.size) fault('empty');
    else if (given.size > MAX_FILE_BYTES) fault('size');
    else {
      const replaced = file ? texts.replaced : '';
      // The type is left to the name: browsers call some files other than the server does.
      const bytes = async () => new Uint8Array(await given.arrayBuffer());
      put({ name, type: '', size: given.size, bytes });
      tell(replaced);
      say(`${name}: ${texts.added} ${replaced}`);
    }
  };

  const input = add(composer, 'input', '');
  input.type = 'file';
  input.hidden = true;
  input.accept = `.${Object.values(FILE_TYPES).flat().join(',.')}`;
  const button = addButton(row, '', '', () => input.click());
  button.setAttribute('aria-label', texts.addFile);
  addIcon(button, 'M12 5v14M5 12h14');
  input.onchange = () => {
    const given = (input.files as FileList)[0];
    // The same file can be chosen again, and the field keeps nothing of it.
    input.value = '';
    field.focus();
    if (given) choose(given);
  };
  input.oncancel = () => field.focus();

  field.onpaste = (event) => {
    const data = event.clipboardData;
    const given = data?.files[0];
    // Cells of a table come as text and as a picture of it: then the text is meant.
    const text = data?.getData('text/plain');
    if (!given || (text && text !== given.name)) return;
    event.preventDefault();
    choose(given);
  };

  // A file let go here would else be opened by the browser, in place of the page.
  const refuse = (event: DragEvent): void => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'none';
  };
  panel.ondrop = panel.ondragover = refuse;

  return {
    fault,
    /** Says once more what is wrong with a file, while that stands above the field. */
    again,
    put,
    file: () => file,
  };
}
