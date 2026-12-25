// The rows of `files` (packages/api-contract/src/contract/files.ts). Bytes and their links are
// not offered.
import type { TenantContract } from '@erp/api-contract';
import { groundsOf, idsOf } from './grounds.ts';
import { defineRules } from './registry.ts';

type Files = TenantContract['files'];

defineRules('files', {
  info: {
    class: 'read',
    about: "Lists the names, sizes and status of the files in one record's attachment field.",
    words: ['attachments', 'documents', 'uploaded'],
    grounds: groundsOf<Files['info']>((_output, input) => idsOf(input.typeId, [input.recordId])),
  },
  pending: {
    class: 'read',
    about: 'Tells the status of files the user uploaded that no record holds yet.',
    words: ['attachments', 'upload', 'scan'],
    grounds: 'none',
  },
  download: {
    class: 'never',
    why: 'It gives or completes a link to the bytes of a file, which works by itself.',
  },
  uploadStart: {
    class: 'never',
    why: 'It gives or completes a link to the bytes of a file, which works by itself.',
  },
  uploadComplete: {
    class: 'never',
    why: 'It finishes an upload of the bytes of a file, which the screen does.',
  },
});
