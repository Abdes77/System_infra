// The server's print folder (design part 10, 4.2 "Server"): who a document is built for, which
// page is a template, the texts printed on paper and the only way an image reaches a document.
// Every read is the person's: nothing here reads as the system.
export { type PrintAccess, printAccess } from './access.ts';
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
  type FoundTemplate,
  findTemplate,
  hasReportBlocks,
  listTemplates,
  type TemplateItem,
  type TemplateRoot,
} from './template.ts';
export { printText } from './text.ts';
