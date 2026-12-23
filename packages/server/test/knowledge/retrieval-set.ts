// The retrieval set of KK3 (autobuild/SPEC.md; TKNWS08): the facts of the source's retriever test
// as rows of `tenant.knowledge_items` (origins mixed, one pinned, one archived) and the questions
// a customer asks about them, each with the title of the fact that should answer it. The source's
// questions come first; the others are written in its style: by word, by asked category only, by
// both, in other wording.
// Adapted from packages/knowledge/src/knowledge/retriever.db.test.ts of the owner's repository
// (THIRD_PARTY.md).
import type { KnowledgeCategory } from '@erp/knowledge';
import type { KnowledgeOrigin } from '../../src/knowledge/items.ts';

export interface SetFact {
  category: KnowledgeCategory;
  title: string;
  content: string;
  origin: KnowledgeOrigin;
  position?: number;
  pinned?: boolean;
  archived?: boolean;
}

export const FACTS: readonly SetFact[] = [
  {
    category: 'services',
    title: 'Services',
    content: 'Roof repair, full replacement and storm inspections.',
    origin: 'manual',
  },
  {
    category: 'services',
    title: 'Metal roofs',
    content: 'We install standing-seam metal roofs.',
    origin: 'manual',
    position: 1,
  },
  {
    category: 'service_area',
    title: 'Service area',
    content: 'Lakewood, Golden, Arvada and Wheat Ridge.',
    origin: 'import',
  },
  {
    category: 'hours',
    title: 'Office hours',
    content: 'Monday to Friday 7am to 5pm, Saturday 8am to noon.',
    origin: 'manual',
  },
  {
    category: 'licenses',
    title: 'License and insurance',
    content: 'Licensed roofing contractor in Colorado, fully insured.',
    origin: 'import',
  },
  {
    category: 'warranties',
    title: 'Workmanship warranty',
    content: '10-year workmanship warranty on full replacements.',
    origin: 'manual',
  },
  {
    category: 'financing',
    title: 'Payment plans',
    content: 'Plans through a lending partner, subject to credit approval.',
    origin: 'manual',
  },
  {
    category: 'reviews',
    title: 'Google rating',
    content: '4.8 stars from 212 reviews.',
    origin: 'import',
  },
  {
    category: 'brands',
    title: 'Shingles',
    content: 'GAF and Owens Corning shingles.',
    origin: 'manual',
  },
  {
    category: 'team',
    title: 'Owner',
    content: 'Family-owned since 1998.',
    origin: 'manual',
    pinned: true,
  },
  {
    category: 'pricing',
    title: 'Inspection fee',
    content: 'Inspections are $149, credited toward repairs over $500.',
    origin: 'manual',
  },
  {
    category: 'faq',
    title: 'Skylights',
    content: 'We replace skylights during a re-roof.',
    origin: 'website',
    position: 0,
  },
  {
    category: 'faq',
    title: 'Gutters',
    content: 'We clean and replace gutters.',
    origin: 'manual',
    position: 1,
  },
  {
    category: 'services',
    title: 'Chimney sweeping',
    content: 'No longer offered.',
    origin: 'manual',
    archived: true,
  },
];

/** A customer's question and the title of the fact expected among the first five answers. */
export interface SetQuestion {
  question: string;
  expected: string;
}

export const QUESTIONS: readonly SetQuestion[] = [
  // The source's questions.
  { question: 'Do you install metal roofs?', expected: 'Metal roofs' },
  { question: 'can I pay monthly?', expected: 'Payment plans' },
  { question: 'are you guys insured', expected: 'License and insurance' },
  { question: 'is it guaranteed?', expected: 'Workmanship warranty' },
  { question: 'how much is an inspection', expected: 'Inspection fee' },
  { question: 'are you open on saturday', expected: 'Office hours' },
  { question: 'do you come out to Golden?', expected: 'Service area' },
  { question: 'who owns the company', expected: 'Owner' },
  { question: 'what do people say about you, any reviews?', expected: 'Google rating' },
  {
    question: 'what warranty do you give on a metal roof replacement',
    expected: 'Workmanship warranty',
  },
  { question: 'replace', expected: 'Gutters' },
  // By word.
  { question: 'Do you clean gutters?', expected: 'Gutters' },
  { question: 'Can you replace a skylight?', expected: 'Skylights' },
  { question: 'Which shingles do you use, GAF?', expected: 'Shingles' },
  { question: 'Do you do storm inspections?', expected: 'Services' },
  { question: 'Do you work in Arvada?', expected: 'Service area' },
  { question: 'Is the company family owned?', expected: 'Owner' },
  { question: 'Do you carry Owens Corning?', expected: 'Shingles' },
  // By asked category only.
  { question: 'Do you offer financing?', expected: 'Payment plans' },
  { question: 'What brands do you use?', expected: 'Shingles' },
  { question: 'What are your hours?', expected: 'Office hours' },
  { question: 'Any discounts or specials right now?', expected: 'Inspection fee' },
  { question: 'Is your work guaranteed?', expected: 'Workmanship warranty' },
  { question: 'Are you bonded?', expected: 'License and insurance' },
  { question: 'Where are you located?', expected: 'Service area' },
  // By both.
  { question: 'What is your Google rating?', expected: 'Google rating' },
  { question: 'Are you licensed in Colorado?', expected: 'License and insurance' },
  { question: 'Is there a warranty on a full replacement?', expected: 'Workmanship warranty' },
  { question: 'Do you service Wheat Ridge?', expected: 'Service area' },
  { question: 'How many stars do you have?', expected: 'Google rating' },
  // In other wording.
  { question: 'How late are you open on Fridays?', expected: 'Office hours' },
  { question: 'Can you fix my roof after a storm?', expected: 'Services' },
  { question: 'Do I need good credit for a payment plan?', expected: 'Payment plans' },
  { question: 'Will you put in new skylights when you redo my roof?', expected: 'Skylights' },
  { question: 'What does an inspection cost?', expected: 'Inspection fee' },
  { question: 'How long has the owner been in business?', expected: 'Owner' },
];
