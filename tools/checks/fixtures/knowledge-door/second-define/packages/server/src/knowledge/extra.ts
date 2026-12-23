import { defineKnowledgeReader } from './readers.ts';
export const extra = defineKnowledgeReader({ key: 'x', speaksTo: 'members', toModel: true });
