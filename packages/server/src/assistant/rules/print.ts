// The rows of `print` (packages/api-contract/src/contract/print.ts).
// A rendered page holds values of records it does not name; a file's download link is not offered.
import { defineRules } from './registry.ts';

defineRules('print', {
  emailPreview: {
    class: 'read',
    about: 'Renders an email template for a record as the user may see it, without sending it.',
    words: ['email', 'draft', 'template'],
    grounds: 'overflow',
  },
  outputGet: {
    class: 'read',
    about: "Tells the state of one of the user's own PDF or spreadsheet files.",
    words: ['export', 'print', 'ready'],
    grounds: 'none',
  },
  outputList: {
    class: 'read',
    about:
      "Lists the user's own PDF and spreadsheet files from printing and reports, newest first.",
    words: ['exports', 'downloads', 'print'],
    grounds: 'none',
  },
  preview: {
    class: 'read',
    about:
      'Renders a print template for one record, such as a quote or an invoice, without making a file.',
    words: ['document', 'invoice', 'quote', 'print'],
    grounds: 'overflow',
  },
  templates: {
    class: 'read',
    about: 'Lists the print templates there are for one record type.',
    words: ['document', 'pdf', 'invoice', 'quote'],
    grounds: 'none',
  },
  outputAttach: {
    class: 'write',
    about:
      'Attaches a PDF the user made from a print template, not a report, to an attachment field of a record.',
    words: ['save', 'pdf', 'upload', 'document'],
    repeat: 'safe',
    ids: { outputId: 'output', typeId: 'type', recordId: 'record', fieldId: 'field' },
  },
  render: {
    class: 'write',
    about: 'Makes a PDF from a print template for one record, kept for the user alone.',
    words: ['print', 'document', 'invoice', 'quote', 'generate'],
    repeat: 'command',
    ids: { pageId: 'page', recordId: 'printed' },
  },
  outputDownload: {
    class: 'never',
    why: 'It gives a download link that works by itself.',
  },
});
