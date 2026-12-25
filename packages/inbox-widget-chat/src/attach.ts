// One file beside the next message: chosen with the button or pasted, checked at once, and shown
// above the field until it goes with the text or is removed. Nothing of it is read here, and no
// preview or address of it is made. Dropping a file is not offered.

import { FILE_TYPES, MAX_FILE_BYTES, type WidgetFile } from '@erp/inbox-widget-client';
import { type Add, addButton, addIcon, type ChatTexts } from './dom.ts';

/** Control characters and the marks that turn the writing. */
const UNSAFE = /[\p{Cc}\p{Bidi_Control}]/gu;
const EXTENSIONS = Object.values(FILE_TYPES).flat();

/**
 * A file's name as text, in a box of its own direction. The marks that turn the writing are left
 * out, so that "gnp.exe" cannot pose as "exe.png". Of a long name the two ends are seen, and a
 * screen reader gets the whole.
 */
export function addName(add: Add, parent: Node, name: string): void {
  const whole = name.replace(UNSAFE, '');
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
  document: Document,
  add: Add,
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
    addName(add, chosen, next.name);
    add(chosen, 'span', '', `${Math.ceil(next.size / 1024)} ${texts.kb}`);
    addButton(add, chosen, 'link', texts.remove, () => {
      put(null);
      field.focus();
    });
  };

  // Both lines are empty and out of sight at first.
  put(null);

  const fault = (problem: keyof ChatTexts['files']): void => {
    const text = texts.files[problem];
    tell(text, true);
    say(text);
  };

  // Every refusal of the server is unreadable, so what can be seen here is said here, at once.
  const choose = (given: File): void => {
    // Some browsers give a pasted picture no name; of a kind that is not taken it is refused below.
    const name = given.name || `picture.${FILE_TYPES[given.type]?.[0]}`;
    // As the server reads a name: without those marks, and without dots and spaces at its ends.
    const kept = name
      .replace(UNSAFE, '')
      .replace(/[\s.]+$/, '')
      .toLowerCase();
    // A refused file leaves the one chosen before. A name that is nothing but its ending has none.
    if (!EXTENSIONS.some((e) => kept.slice(1).endsWith(`.${e}`))) fault('type');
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
  input.accept = `.${EXTENSIONS.join(',.')}`;
  const button = addButton(add, row, '', '', () => input.click());
  button.setAttribute('aria-label', texts.addFile);
  addIcon(document, button, 'M12 5v14M5 12h14');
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

  return { fault, put, file: () => file };
}
