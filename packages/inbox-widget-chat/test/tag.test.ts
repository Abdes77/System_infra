import { describe, expect, it } from 'vitest';
import { readTag } from '../src/tag.ts';

function tag(attributes: Record<string, string>): HTMLScriptElement {
  const script = document.createElement('script');
  // Not connected, so nothing is loaded.
  for (const [name, value] of Object.entries(attributes)) script.setAttribute(name, value);
  return script;
}

describe('readTag', () => {
  it('reads what the snippet writes', () => {
    const script = tag({
      src: 'https://acme.app.example:8443/widget/v1/chat.js?v=1#top',
      'data-key': 'wpk_x',
      'data-title': 'Acme',
      'data-color': '#1C3d63',
    });
    expect(readTag(script)).toEqual({
      baseUrl: 'https://acme.app.example:8443',
      key: 'wpk_x',
      title: 'Acme',
      color: '#1C3d63',
    });
  });

  it('leaves out what is missing, and gives the key as it is written', () => {
    const src = 'https://acme.app.example/widget/v1/chat.js';
    const absent = { baseUrl: 'https://acme.app.example', title: undefined, color: undefined };
    expect(readTag(tag({ src }))).toEqual({ ...absent, key: '' });
    expect(readTag(tag({ src, 'data-key': ' k ' }))).toEqual({ ...absent, key: ' k ' });
  });

  it('counts a title as the page that makes the snippet does: in UTF-16 units', () => {
    const src = 'https://acme.app.example/widget/v1/chat.js';
    expect(readTag(tag({ src, 'data-title': '👋'.repeat(30) })).title).toBe('👋'.repeat(30));
    expect(readTag(tag({ src, 'data-title': '👋'.repeat(31) })).title).toBeUndefined();
  });

  it('throws where the script has no address', () => {
    expect(() => readTag(tag({ 'data-key': 'wpk_x' }))).toThrow(TypeError);
  });
});
