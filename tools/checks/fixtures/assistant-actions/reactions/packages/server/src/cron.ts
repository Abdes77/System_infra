import { SAVED } from '@erp/fake';

export const outboxHandlers = {
  'config.published': handler,
  'record.deleted': handler,
  [SAVED]: handler,
  [topicOf('saved')]: handler,
  ...more(),
};
outboxHandlers['*'] = handler;
