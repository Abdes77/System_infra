// A record type "Call" that points at the deal, for the tests of the related records.
import type { ResolvedRecordType } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import { DEAL, fieldOf, RECORD } from './helpers.tsx';

export const CALL = '0190a2c4-0000-7000-8000-0000000000e1';
export const CALL_DEAL = '0190a2c4-0000-7000-8000-000000000e11';
export const CALL_DATE = '0190a2c4-0000-7000-8000-000000000e12';
export const CALL_PLANNED = '0190a2c4-0000-7000-8000-000000000e13';
export const CALL_TITLE = '0190a2c4-0000-7000-8000-000000000e14';
export const CALL_OTHER = '0190a2c4-0000-7000-8000-000000000e15';

export function callType(create = true): ResolvedRecordType {
  return {
    id: CALL,
    key: 'x_call',
    name: { en: 'Call' },
    pluralName: { en: 'Calls' },
    storage: 'json',
    fields: [
      fieldOf(CALL_DEAL, 'x_deal', 'reference', 'Deal', { targetTypeId: DEAL }),
      fieldOf(CALL_OTHER, 'x_also', 'reference', 'Also', { targetTypeId: DEAL }),
      fieldOf(CALL_DATE, 'x_at', 'dateTime', 'Happened'),
      fieldOf(CALL_PLANNED, 'x_day', 'date', 'Day'),
      fieldOf(CALL_TITLE, 'x_subject', 'text', 'Subject'),
    ],
    access: {
      read: { allow: true },
      create: { allow: create },
      update: { allow: true },
      delete: { allow: true },
    },
  } as unknown as ResolvedRecordType;
}

export const callSource = (over: object = {}) => ({
  typeId: CALL,
  fieldId: CALL_DEAL,
  dateFieldId: CALL_DATE,
  titleFieldId: CALL_TITLE as string | undefined,
  ...over,
});

export function callRow(
  id: string,
  at: string | null,
  over: Record<string, string | null> = {},
): RecordRow {
  return {
    id,
    typeId: CALL,
    version: 1,
    values: {
      [CALL_DEAL]: RECORD,
      [CALL_TITLE]: `Subject ${id}`,
      ...(at ? { [CALL_DATE]: at } : {}),
      ...over,
    },
  } as unknown as RecordRow;
}
