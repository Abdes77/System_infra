// @erp/blocks/document: the parts of a document's page for screens that are no block (the builder's
// preview panel, "My files"). An entry of its own, so that no page loads them with its first load:
// import it from a lazily loaded file only.
export { DocumentActions, type DocumentActionsProps } from './DocumentActions.tsx';
export { DocumentFrame, type DocumentFrameProps } from './DocumentFrame.tsx';
export { DocumentPreview, type DocumentPreviewProps } from './DocumentPreview.tsx';
export { EmailPreview, type EmailPreviewProps } from './EmailPreview.tsx';
export { ReaderBoundary, type ReaderBoundaryProps } from './ReaderBoundary.tsx';
export { RecordSearch, type RecordSearchProps } from './RecordSearch.tsx';
