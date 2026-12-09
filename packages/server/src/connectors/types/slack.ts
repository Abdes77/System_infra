// The `slack` connector (docs/design/part-08.md 2.13 and 4.2): a packaged connector with the
// fixed host hooks.slack.com. The secret `webhookPath` is the path of an incoming webhook
// (`/services/T.../B.../...`); the request names it as `{{secret:webhookTail}}` after a literal
// `/services/`, because the gate refuses a placeholder before the first `/` of the path.

import { ConnectorInputError, defineConnector } from '../registry.ts';
import { connectorText } from '../text.ts';

export const SLACK_HOST = 'hooks.slack.com';
const PREFIX = '/services/';
const MAX_TEXT = 40_000;
/** `/services/` then one or more segments of letters, digits, `_` and `-`. */
const WEBHOOK_PATH = /^\/services\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/;

const L = (key: string) => `connectors:slack.${key}`;

/** Whether `value` is the path of a Slack incoming webhook. */
export function isSlackWebhookPath(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 512 && WEBHOOK_PATH.test(value);
}

export const slack = defineConnector({
  key: 'slack',
  feature: 'connectors.slack',
  nameKey: L('name'),
  hosts: { fixed: [SLACK_HOST] },
  settings: [],
  secrets: [{ name: 'webhookPath', labelKey: L('secrets.webhookPath') }],
  operations: [
    {
      key: 'post_message',
      labelKey: L('operations.post_message.label'),
      input: [
        {
          name: 'text',
          type: 'text',
          labelKey: L('operations.post_message.text'),
          required: true,
          max: MAX_TEXT,
        },
      ],
      output: [],
      build(_conn, input) {
        const text = input.text;
        if (typeof text !== 'string' || text.trim() === '' || text.length > MAX_TEXT) {
          throw new ConnectorInputError('invalid_text', 'text');
        }
        return {
          method: 'POST',
          url: `https://${SLACK_HOST}${PREFIX}{{secret:webhookTail}}`,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text }),
        };
      },
      // Slack answers `200 ok` as plain text; there is nothing to read.
      read: () => ({}),
    },
  ],
  test: {
    operation: 'post_message',
    input: { text: connectorText('slack.testMessage') },
    ok: (status) => status >= 200 && status < 300,
  },
  deriveSecrets(values): Record<string, string> {
    const path = values.webhookPath;
    if (path === undefined || path === '') return {};
    if (!isSlackWebhookPath(path)) {
      throw new ConnectorInputError('invalid_secret', 'secrets.webhookPath');
    }
    return { webhookTail: path.slice(PREFIX.length) };
  },
});
