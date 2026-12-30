// The place for files (TIMPSCS03): several dropped or chosen, a folder or text dropped, disabled,
// what is said while files are held over it, and the way by keyboard.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FileDrop, type FileDropProps } from '../src';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
const onFiles = vi.fn<(files: File[]) => void>();

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  onFiles.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

const render = (node: ReactNode) => act(() => root.render(node));
const show = (props: Partial<FileDropProps> = {}) =>
  render(
    <FileDrop
      accept={['.csv', '.xlsx']}
      multiple
      texts={{ title: 'Drop files here', hint: 'CSV or Excel', choose: 'Choose', over: 'Let go' }}
      onFiles={onFiles}
      {...props}
    />,
  );

function one<T extends HTMLElement>(selector: string): T {
  const found = host.querySelector<T>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
}
const place = () => one('[data-slot="file-drop"]');
const button = () => one<HTMLButtonElement>('button');
const input = () => one<HTMLInputElement>('input[type="file"]');
const said = () => one('[role="status"]').textContent;

const csv = new File(['a;b'], 'a.csv');
const exe = new File(['MZ'], 'b.exe');

const item = (file: File, isDirectory = false) => ({
  kind: 'file',
  webkitGetAsEntry: () => ({ isDirectory }),
  getAsFile: () => file,
});
const text = { kind: 'string', getAsFile: () => null, webkitGetAsEntry: () => null };
const FILES = { types: ['Files'], items: [item(csv), item(exe)], files: [csv, exe] };
const TEXT = { types: ['text/plain'], items: [text], files: [] };

/** Fires a drag event with what is held; the event tells whether the browser was kept out. */
function drag(type: string, held: object, target: Element = place(), to: Element | null = null) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const dataTransfer = { dropEffect: 'none', ...held };
  Object.defineProperties(event, {
    dataTransfer: { value: dataTransfer },
    relatedTarget: { value: to },
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return { prevented: event.defaultPrevented, effect: dataTransfer.dropEffect };
}

function choose(files: File[]) {
  // The browser's list is a live one: emptying the input empties it.
  const list = [...files];
  Object.defineProperty(input(), 'files', { configurable: true, value: list });
  Object.defineProperty(input(), 'value', {
    configurable: true,
    get: () => list[0]?.name ?? '',
    set: () => list.splice(0),
  });
  act(() => {
    input().dispatchEvent(new Event('change', { bubbles: true }));
  });
}

describe('FileDrop', () => {
  it('gives several dropped files at once, and judges none', () => {
    show();
    expect(drag('dragover', FILES)).toEqual({ prevented: true, effect: 'copy' });
    expect(drag('drop', FILES).prevented).toBe(true);
    expect(onFiles.mock.calls).toEqual([[[csv, exe]]]);
    // The number is the caller's rule as well.
    show({ multiple: false });
    drag('drop', FILES);
    expect(onFiles).toHaveBeenLastCalledWith([csv, exe]);
  });

  it('takes the list of files where a browser gives no items', () => {
    show();
    drag('drop', { types: ['Files'], files: [csv] });
    expect(onFiles.mock.calls).toEqual([[[csv]]]);
  });

  it('gives several chosen files, and the same one again', () => {
    show();
    expect(input().multiple).toBe(true);
    expect(input().accept).toBe('.csv,.xlsx');
    choose([csv, exe]);
    expect(input().value).toBe('');
    choose([csv]);
    expect(onFiles.mock.calls).toEqual([[[csv, exe]], [[csv]]]);
  });

  it('says nothing when the choice is closed without a file', () => {
    show();
    choose([]);
    expect(onFiles).not.toHaveBeenCalled();
  });

  it('gives no file for a folder or a text, and leaves held text to the browser', () => {
    show();
    drag('drop', { types: ['Files'], items: [item(csv, true)], files: [csv] });
    expect(drag('dragover', TEXT).prevented).toBe(false);
    expect(said()).toBe('');
    drag('drop', TEXT);
    expect(onFiles).not.toHaveBeenCalled();
    drag('drop', { types: ['Files'], items: [item(csv, true), item(exe)], files: [csv, exe] });
    expect(onFiles.mock.calls).toEqual([[[exe]]]);
  });

  it('shows and says that files are held over it, until they leave or are dropped', () => {
    show();
    expect(said()).toBe('');
    drag('dragenter', FILES);
    expect(said()).toBe('Let go');
    expect(place().dataset.over).toBe('true');
    expect(one('[data-slot="file-drop-title"]').textContent).toBe('Let go');
    // Onto the button inside it: still over the place.
    drag('dragleave', FILES, place(), button());
    expect(said()).toBe('Let go');
    drag('dragleave', FILES, place(), document.body);
    expect(said()).toBe('');
    expect(place().dataset.over).toBeUndefined();
    drag('dragover', FILES);
    drag('drop', FILES);
    expect(said()).toBe('');
    expect(one('[data-slot="file-drop-title"]').textContent).toBe('Drop files here');
  });

  it('takes nothing while disabled, and still keeps the browser from opening the file', () => {
    show({ disabled: true });
    expect(button().disabled).toBe(true);
    expect(input().disabled).toBe(true);
    expect(drag('dragover', FILES)).toEqual({ prevented: true, effect: 'none' });
    expect(said()).toBe('');
    expect(drag('drop', FILES).prevented).toBe(true);
    choose([csv]);
    expect(onFiles).not.toHaveBeenCalled();
  });

  it('is reached by keyboard: a real button, with the hint, opens the choice', () => {
    show();
    const open = vi.spyOn(input(), 'click').mockImplementation(() => {});
    // A native button that is in the tab order: Enter and Space are its click.
    expect(button().type).toBe('button');
    expect(button().tabIndex).toBe(0);
    expect(button().closest('[hidden], [aria-hidden="true"], [inert]')).toBeNull();
    act(() => button().focus());
    expect(document.activeElement).toBe(button());
    act(() => button().click());
    expect(open).toHaveBeenCalledTimes(1);
    expect(button().textContent).toBe('Choose');
    const hint = button().getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(hint)?.textContent).toBe('CSV or Excel');
    expect(place().getAttribute('role')).toBe('group');
    expect(place().getAttribute('aria-label')).toBe('Drop files here');
    // The input itself is no second stop.
    expect(input().hidden).toBe(true);
    expect(input().tabIndex).toBe(-1);
  });
});
