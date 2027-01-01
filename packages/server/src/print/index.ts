// The server's print folder (design part 10, 4.2 "Server"): who a document is built for, which
// page is a template, the texts printed on paper, the only way an image reaches a document, the
// loader of a template's data, the build of a template for one person, its PDF (`renderDocumentPdf`,
// design 10.1: part 15 imports it from `@erp/server/print`), its e-mail (`renderEmailTemplate`,
// parts 8 and 15) and the outputs kept for that person.
// Every read is the person's: nothing here reads as the system.
export { type PrintAccess, printAccess } from './access.ts';
export {
  type BuildNotice,
  type BuildParts,
  type BuildPrintInput,
  type BuildRoot,
  type BuiltPrint,
  buildPrint,
  type PrintBuildAccess,
} from './build.ts';
export {
  EMAIL_LINE_MAX,
  emailOf,
  plainLine,
  type RenderEmailInput,
  type RenderedEmail,
  renderEmailTemplate,
} from './email.ts';
export {
  DOCUMENT_IMAGE_BYTES,
  type FieldImageRef,
  IMAGE_MAX_BYTES,
  type ImageAccess,
  type ImageBudget,
  imageBudget,
  type LoadImageRef,
  type LogoImageRef,
  loadImage,
  PRINT_IMAGE_TYPES,
} from './images.ts';
export {
  type LoadedPrint,
  type LoadPrintInput,
  loadPrintCtx,
  PRINT_LIST_PAGE,
  PrintDeadlineError,
  type PrintEmpty,
  type PrintRenderCode,
  PrintRenderError,
  type PrintStrictCode,
  PrintStrictError,
} from './load.ts';
export {
  claimOutput,
  createOutput,
  failOutput,
  finishOutput,
  listOutputs,
  type NewOutput,
  OUTPUT_KEEP_DAYS,
  type OutputFileKind,
  type OutputFormat,
  type OutputPosition,
  type OutputRow,
  type OutputSource,
  type OutputState,
  OutputStoreMissingError,
  outputForDownload,
  outputIn,
  PDF_CONTENT_TYPE,
  PRINT_OUTPUT_KIND,
  REPORT_EXPORT_KIND,
  readOutput,
  type StoredOutputFile,
  storeOutputFile,
  XLSX_CONTENT_TYPE,
} from './outputs.ts';
export { type RenderDocumentInput, type RenderedDocument, renderDocumentPdf } from './render.ts';
export {
  type FoundTemplate,
  findTemplate,
  hasReportBlocks,
  listTemplates,
  reportPageOf,
  type TemplateItem,
  type TemplateRoot,
} from './template.ts';
export { printText } from './text.ts';
