// The staff workspace's first block, `staffws.note`: its settings, how it is drawn in both tones,
// empty, with links and markup, in the test language, and on paper.
import { readFileSync } from 'node:fs';
import {
  BlockDefinitionError,
  BlockMigrationError,
  createRegistry,
  migrateNode,
  type PrintContext,
  registerStandardBlocks,
  settingsJsonSchema,
} from '@erp/blocks';
import { initI18n } from '@erp/i18n';
import { afterEach, describe, expect, it } from 'vitest';
import { registry as consoleRegistry } from '../../../../apps/admin/src/blocks.ts';
import { registerStaffBlocks } from '../../src';
import { registerWorkspaceBlocks, STAFF_WORKSPACE_MARKER } from '../../src/workspace';
import { noteBlock } from '../../src/workspace/note/definition.ts';
import { foreignWords, type Lang, type Mounted, mount } from '../helpers.tsx';

const registry = createRegistry();
registerWorkspaceBlocks(registry);

let ui: Mounted | undefined;
afterEach(() => ui?.unmount());

const node = (settings: Record<string, unknown>) => ({
  id: 'n1',
  type: 'staffws.note',
  v: 1,
  settings: settings as never,
});

const { default: Note } = await noteBlock.component();

async function draw(settings: Record<string, unknown>, lang: Lang = 'en') {
  const stored = migrateNode(noteBlock, node(settings)).settings;
  ui = mount();
  ui.render(<Note id="n1" settings={stored} emit={() => undefined} />, lang);
  return ui.host.querySelector('[data-slot=staffws-note]') as HTMLElement;
}

describe('staffws.note', () => {
  it.each([
    ['info', 'Information'],
    ['warning', 'Warning'],
  ])('says the tone %s in words', async (tone, word) => {
    const note = await draw({ markdown: 'Lunch at **noon**', tone });
    expect(note.querySelector('[data-slot=badge]')?.textContent).toBe(word);
    expect(note.getAttribute('data-tone')).toBe(tone);
    expect(note.getAttribute('data-origin')).toBe(STAFF_WORKSPACE_MARKER);
    expect(STAFF_WORKSPACE_MARKER).toBe('STAFF_WORKSPACE::blocks-staff::7f3a');
    expect(note.querySelector('strong')?.textContent).toBe('noon');
  });

  it.each(['', '  \n '])('a new note without text %j can still be seen', async (markdown) => {
    const note = await draw({ markdown, tone: 'info' });
    expect(note.textContent).toContain('Information');
    expect(note.textContent).toContain('This note has no text yet.');
  });

  it('keeps lines apart: headings and lists are drawn', async () => {
    const note = await draw({ markdown: '# Today\n\n- one\n- two', tone: 'info' });
    expect(note.querySelector('h2')?.textContent).toBe('Today');
    expect(note.querySelectorAll('li')).toHaveLength(2);
  });

  it('follows safe links only and never builds HTML from the text', async () => {
    const note = await draw({
      markdown:
        '[ok](https://example.com) [bad](javascript:alert) [data](data:text/html,x) <img src=x onerror=alert(1)> <script>x</script>',
      tone: 'info',
    });
    const links = [...note.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://example.com']);
    expect(links[0]?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(note.querySelector('img, script')).toBeNull();
    expect(note.textContent).toContain('<img src=x onerror=alert(1)> <script>x</script>');
  });

  it('holds no word of its own outside the catalog', async () => {
    for (const settings of [
      { markdown: 'Zyx', tone: 'warning' },
      { markdown: '', tone: 'info' },
    ]) {
      const note = await draw(settings, 'ar-XB');
      expect(note.textContent).toContain('⟦');
      expect(foreignWords(ui?.host as HTMLElement, ['Zyx'])).toEqual([]);
      ui?.unmount();
      ui = undefined;
    }
  });

  it('takes 5,000 characters and refuses 5,001, and any other tone', () => {
    const at = (markdown: string, tone = 'info') =>
      migrateNode(noteBlock, node({ markdown, tone }));
    expect(at('a'.repeat(5000)).settings.markdown).toHaveLength(5000);
    expect(() => at('a'.repeat(5001))).toThrow(BlockMigrationError);
    expect(() => at('a', 'danger')).toThrow(BlockMigrationError);
    expect(() => migrateNode(noteBlock, node({ markdown: 'a' }))).toThrow(BlockMigrationError);
  });

  it('asks for both settings, so the form offers no empty tone', () => {
    const schema = settingsJsonSchema(noteBlock);
    expect(schema.required).toEqual(['markdown', 'tone']);
    expect(schema.properties).toMatchObject({
      markdown: { type: 'string', maxLength: 5000, 'x-widget': 'markdown' },
      tone: { enum: ['info', 'warning'] },
    });
  });

  it('is a block of the staff feature that reads nothing', () => {
    expect(noteBlock.feature).toBe('staff');
    expect(noteBlock.data).toBeUndefined();
    expect(noteBlock.ahead).toBeUndefined();
  });

  it('prints its tone as a word and then its text', async () => {
    const i18n = await initI18n({
      fetcher: async (url) => ({
        ok: true,
        json: async () => JSON.parse(readFileSync(`packages/i18n${url}`, 'utf8')) as unknown,
      }),
    });
    const t = i18n.getFixedT('en', 'records');
    const ctx = { t: (key: string) => t(key) } as PrintContext;
    const printed = noteBlock.print?.(
      { id: 'n1', settings: { markdown: 'Door code', tone: 'warning' }, emit: () => undefined },
      ctx,
    );
    expect(printed).toEqual({
      kind: 'stack',
      children: [
        { kind: 'text', text: 'Warning', style: 'heading' },
        { kind: 'text', text: 'Door code' },
      ],
    });
    // The namespace is loaded by `initI18n` itself, not only written in the file.
    expect(i18n.t('note.tone.info', { ns: 'staffws' })).toBe('Information');
    expect(i18n.getFixedT('en', 'builder')('pages.block.staffws.note')).toBe('Team note');
  });

  it('is registered once, and only where the staff blocks are', () => {
    expect(() => registerWorkspaceBlocks(registry)).toThrow(BlockDefinitionError);
    const standard = createRegistry();
    registerStandardBlocks(standard);
    expect(standard.get('staffws.note')).toBeUndefined();
    registerStaffBlocks(standard);
    expect(standard.get('staffws.note')).toBe(noteBlock);
    expect(() => registerStaffBlocks(standard)).toThrow(BlockDefinitionError);
    expect(consoleRegistry.get('staffws.note')).toBe(noteBlock);
  });
});
