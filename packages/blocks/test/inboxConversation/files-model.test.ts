import { describe, expect, it, vi } from 'vitest';
import {
  fileRefusalKey,
  fileSize,
  followIn,
  hasRunOut,
  heldKey,
  isFinal,
  isPicture,
} from '../../src/blocks/inboxConversation/files-model.ts';
import { openTab } from '../../src/files-model.ts';
import type { InboxRefusal } from '../../src/inbox.ts';

const refused = (refusal: string, noAnswer = false) =>
  ({ code: 'CONFLICT', refusal, noAnswer }) as InboxRefusal;

describe('the files of a message', () => {
  it('shows PNG, JPEG, GIF and WebP as pictures and nothing else', () => {
    for (const type of ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'IMAGE/PNG']) {
      expect(isPicture(type), type).toBe(true);
    }
    for (const type of ['image/svg+xml', 'application/pdf', 'image/heic', 'text/html', '']) {
      expect(isPicture(type), type).toBe(false);
    }
  });

  it('has a sentence for every state but a clean one', () => {
    expect(heldKey('clean')).toBe(null);
    expect(heldKey('uploading')).toBe('files.checking');
    expect(heldKey('scanning')).toBe('files.checking');
    expect(heldKey('infected')).toBe('files.blocked');
    expect(heldKey('failed')).toBe('files.failed');
    expect(heldKey('later' as never)).toBe('files.checking');
  });

  it('has a sentence for each refusal of a link', () => {
    expect(fileRefusalKey(refused('file_not_ready'))).toBe('files.notReady');
    expect(fileRefusalKey(refused('file_blocked'))).toBe('files.blocked');
    expect(fileRefusalKey(refused('files_not_configured'))).toBe('files.notConfigured');
    expect(fileRefusalKey(refused('NOT_FOUND'))).toBe('files.gone');
    expect(fileRefusalKey(refused('INTERNAL_SERVER_ERROR'))).toBe('files.linkFailed');
    expect(fileRefusalKey(refused('', true))).toBe('files.linkFailed');
    expect(fileRefusalKey(refused('SIGNIN_REQUIRED'))).toBe('error.SIGNIN_REQUIRED');
    expect(fileRefusalKey(refused('TENANT_BUSY'))).toBe('error.TENANT_BUSY.read');
    expect(isFinal('files.blocked') && isFinal('files.gone')).toBe(true);
    expect(isFinal('files.notReady') || isFinal('files.linkFailed')).toBe(false);
  });

  it('counts a link as run out near the end of its minute', () => {
    expect(hasRunOut(1_000, 1_000)).toBe(false);
    expect(hasRunOut(1_000, 50_999)).toBe(false);
    expect(hasRunOut(1_000, 51_000)).toBe(true);
  });

  it('says a size in the unit that fits', () => {
    const words = [0, 1, 512, 999, 1000, 12_345, 999_600, 1_234_567, 25_000_000, 2.5e9, -1].map(
      (n) => fileSize(n, 'en'),
    );
    expect(words).toEqual([
      '0 bytes',
      '1 byte',
      '512 bytes',
      '999 bytes',
      '1 kB',
      '12 kB',
      '1 MB',
      '1.2 MB',
      '25 MB',
      '2.5 GB',
      '0 bytes',
    ]);
  });

  it('follows the link in the opened tab, and not in a closed one', () => {
    const followed: { href: string; rel: string }[] = [];
    const link = { href: '', rel: '', click: () => followed.push({ ...link }) };
    const append = vi.fn();
    const tab = { closed: false, document: { createElement: () => link, body: { append } } };
    followIn(tab as unknown as Window, 'https://files.example.test/a');
    expect(append).toHaveBeenCalledWith(link);
    expect(followed).toMatchObject([
      { href: 'https://files.example.test/a', rel: 'noopener noreferrer' },
    ]);
    followIn({ closed: true } as Window, 'https://files.example.test/a');
    expect(followed).toHaveLength(1);
  });

  it('opens a tab that has no hold of this one and nothing of its session storage', () => {
    const clear = vi.fn();
    const tab = { opener: window as unknown, sessionStorage: { clear } };
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    expect(openTab()).toBe(tab);
    expect(open.mock.calls).toEqual([['', '_blank']]);
    expect(tab.opener).toBe(null);
    expect(clear).toHaveBeenCalledTimes(1);
    // A browser that keeps nothing refuses the storage as a whole; one that blocks the tab gives none.
    const refusing = {
      get sessionStorage(): Storage {
        throw new DOMException('refused', 'SecurityError');
      },
    };
    open.mockReturnValue(refusing as unknown as Window);
    expect(openTab()).toBe(refusing);
    open.mockReturnValue(null);
    expect(openTab()).toBe(null);
    open.mockRestore();
  });
});
