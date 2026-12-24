// The menu of the frame with the script: what closes it, in both directions of writing.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { menu } from '../../src/client/menu.ts';

const MARKUP = `
  <a id="before" href="/before">Before</a>
  <details data-module="menu">
    <summary>Menu</summary>
    <ul>
      <li><a id="other" href="https://site.example/about">About</a></li>
      <li><a id="same" href="https://site.example/home#s-prices"><span>Prices</span></a></li>
      <li><a id="self" href="https://site.example/home">Home</a></li>
      <li><a id="elsewhere" href="https://site.example/about#s-team">Team</a></li>
    </ul>
  </details>
  <p id="text">Text</p>
  <a id="after" href="/after">After</a>`;

const byId = (id: string) => document.getElementById(id) as HTMLElement;
const details = () => document.querySelector('details') as HTMLDetailsElement;
const summary = () => document.querySelector('summary') as HTMLElement;
const escapeKey = (target: Element) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
/** A click on a link as the module sees it, without leaving the page of the test. */
const click = (target: Element) => {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true });
  document.addEventListener('click', (e) => e.preventDefault(), { once: true });
  target.dispatchEvent(event);
};

beforeEach(() => {
  window.location.href = 'https://site.example/home#top';
});

// The module listens on the document, which lives on: each test gets a page of its own.
afterEach(() => {
  document.body.replaceChildren();
});

describe.each(['ltr', 'rtl'])('the menu, %s', (dir) => {
  beforeEach(() => {
    document.documentElement.dir = dir;
    document.body.innerHTML = MARKUP;
    menu(details());
  });

  it('opens nothing by itself', () => {
    expect(details().open).toBe(false);
    escapeKey(document.body);
    click(byId('text'));
    expect(details().open).toBe(false);
  });

  it('closes on Escape and gives the focus back to the summary', () => {
    details().open = true;
    byId('other').focus();
    escapeKey(byId('other'));
    expect(details().open).toBe(false);
    expect(document.activeElement).toBe(summary());
  });

  it('closes on Escape when nothing in it has the focus', () => {
    details().open = true;
    escapeKey(document.body);
    expect(details().open).toBe(false);
    expect(document.activeElement).toBe(summary());
  });

  it('leaves the focus alone on Escape when it is closed, and ignores other keys', () => {
    byId('after').focus();
    escapeKey(byId('after'));
    expect(document.activeElement).toBe(byId('after'));
    details().open = true;
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(details().open).toBe(true);
  });

  it.each(['click', 'pointerup'])('closes on a %s outside, and not on one inside', (type) => {
    details().open = true;
    details()
      .querySelector('ul')
      ?.dispatchEvent(new MouseEvent(type, { bubbles: true }));
    details()
      .querySelector('li')
      ?.dispatchEvent(new MouseEvent(type, { bubbles: true }));
    expect(details().open).toBe(true);
    byId('text').dispatchEvent(new MouseEvent(type, { bubbles: true }));
    expect(details().open).toBe(false);
  });

  it.each(['before', 'after'])('closes when the focus leaves it for the link %s', (id) => {
    details().open = true;
    summary().focus();
    byId('other').focus();
    byId('same').focus();
    expect(details().open).toBe(true);
    byId(id).focus();
    expect(details().open).toBe(false);
  });

  it('stays open when the focus goes nowhere', () => {
    details().open = true;
    byId('other').focus();
    byId('other').blur();
    expect(details().open).toBe(true);
  });

  it('closes for a link to a place on the same page', () => {
    details().open = true;
    click(byId('same').firstElementChild as Element);
    expect(details().open).toBe(false);
  });

  it.each(['other', 'self', 'elsewhere'])('leaves a link to a page (%s) to the browser', (id) => {
    details().open = true;
    click(byId(id));
    expect(details().open).toBe(true);
  });
});
