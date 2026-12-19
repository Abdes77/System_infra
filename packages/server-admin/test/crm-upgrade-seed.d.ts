// The template seed is plain JavaScript; the CRM upgrade test (T10DS04) also reads a template folder
// and computes the operations between two documents with it.
declare module '*/seed/templates.mjs' {
  export function readTemplate(folder: string): {
    id: string;
    key: string;
    name: string;
    doc: import('@erp/config').ConfigDoc;
  };
  export function opsBetween(
    base: import('@erp/config').ConfigDoc,
    want: import('@erp/config').ConfigDoc,
  ): unknown[];
}
