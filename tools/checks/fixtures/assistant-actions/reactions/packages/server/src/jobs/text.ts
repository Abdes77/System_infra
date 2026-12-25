export const isSave = (topic: string) => topic === 'record.updated';
export const query = (kind: string) => [`where topic = 'record.created'`, `record.${kind}`];
