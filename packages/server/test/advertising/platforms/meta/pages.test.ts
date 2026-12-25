// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PAGE_OPERATIONS, pageRefusal } from '../../../../src/advertising/platforms/meta/pages.ts';
import { allOperations } from './fixtures.ts';

const NEED_A_PAGE = [
  ...['createLeadForm', 'listLeadForms', 'listLeads'],
  ...['readPageFields', 'removeLeadField', 'subscribeLeads'],
];
const OTHERS = [...allOperations.keys()].filter((name) => !NEED_A_PAGE.includes(name));

describe('operations with the token of a Page', () => {
  it('are exactly six, each an operation of the wire', () => {
    expect([...PAGE_OPERATIONS].sort()).toEqual(NEED_A_PAGE);
    expect(OTHERS).toHaveLength(allOperations.size - 6);
  });

  it.each(NEED_A_PAGE)('%s is refused without a Page and only then', (operation) => {
    for (const none of [null, undefined, '']) {
      expect(pageRefusal(operation, none)).toBe('page_missing');
    }
    expect(pageRefusal(operation, '3001')).toBeNull();
  });

  it.each([...OTHERS, 'getLeadForm', ''])('%j is never refused', (operation) => {
    for (const pageId of [null, undefined, '', '3001']) {
      expect(pageRefusal(operation, pageId)).toBeNull();
    }
  });
});
