// The closed list of the knowledge readers (step TWS5S04; Q45.504): who the seven are, and that
// only these very objects are taken.
import { closeConnections } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { UnknownKnowledgeReaderError } from '../../src/knowledge/errors.ts';
import * as list from '../../src/knowledge/readers.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const {
  KNOWLEDGE_READERS,
  assertKnowledgeReader,
  defineKnowledgeReader,
  replyReader,
  searchReader,
} = list;

const EXPECTED = [
  [list.websiteReader, 'website', 'public', true],
  [list.replyReader, 'reply', 'public', true],
  [list.advertisingReader, 'advertising', 'public', true],
  [list.finderReader, 'finder', 'public', true],
  [list.assistantReader, 'assistant', 'members', true],
  [list.searchReader, 'search', 'members', false],
  [list.extractReader, 'extract', 'public', true],
] as const;

describe('the knowledge readers', () => {
  it('are these seven, each frozen and taken', () => {
    expect(KNOWLEDGE_READERS).toEqual(EXPECTED.map(([reader]) => reader));
    for (const [reader, key, speaksTo, toModel] of EXPECTED) {
      expect(reader).toEqual({ key, speaksTo, toModel });
      expect(Object.isFrozen(reader), key).toBe(true);
      expect(() => assertKnowledgeReader(reader)).not.toThrow();
    }
  });

  it('cannot be changed, and neither can the list', () => {
    expect(Object.isFrozen(KNOWLEDGE_READERS)).toBe(true);
    expect(() => (KNOWLEDGE_READERS as list.KnowledgeReader[]).push(replyReader)).toThrow(
      TypeError,
    );
    expect(() => {
      replyReader.speaksTo = 'members';
    }).toThrow(TypeError);
    expect(replyReader.speaksTo).toBe('public');
  });

  it('refuses every forged reader, without naming it', () => {
    const forged: [string, unknown][] = [
      ['the key as text', 'reply'],
      ['written by hand', { key: 'reply', speaksTo: 'public', toModel: true }],
      ['a spread copy', { ...replyReader }],
      ['a spread copy that speaks to members', { ...replyReader, speaksTo: 'members' }],
      ['through JSON', JSON.parse(JSON.stringify(searchReader))],
      ['Object.create', Object.create(replyReader)],
      ['a proxy', new Proxy(replyReader, {})],
      ['undefined', undefined],
      ['null', null],
      ['the list', KNOWLEDGE_READERS],
    ];
    for (const [what, value] of forged) {
      let thrown: unknown;
      try {
        assertKnowledgeReader(value);
      } catch (error) {
        thrown = error;
      }
      expect(thrown, what).toBeInstanceOf(UnknownKnowledgeReaderError);
      expect((thrown as UnknownKnowledgeReaderError).code, what).toBe('knowledge_unknown_reader');
      expect((thrown as Error).message, what).toBe('knowledge: unknown reader');
    }
  });

  it('is closed: a later definition throws and adds nothing', () => {
    const late = { key: 'late', speaksTo: 'members', toModel: true } as const;
    expect(() => defineKnowledgeReader(late)).toThrow('closed');
    expect(() => assertKnowledgeReader(late)).toThrow(UnknownKnowledgeReaderError);
    expect(KNOWLEDGE_READERS).toHaveLength(EXPECTED.length);
  });

  it('has no function that finds a reader by its key', () => {
    const functions = Object.entries(list)
      .filter(([, value]) => typeof value === 'function')
      .map(([name]) => name);
    expect(functions.sort()).toEqual(['assertKnowledgeReader', 'defineKnowledgeReader']);
  });
});
