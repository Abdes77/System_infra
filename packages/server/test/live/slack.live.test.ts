// Posts one real message to a Slack incoming webhook through the gate. Run with
// `LIVE_SLACK_WEBHOOK_PATH=/services/... pnpm test:live slack`; skipped without it.
import { writeSync } from 'node:fs';
import { egressFromEnv } from '@erp/egress';
import { describe, expect, it } from 'vitest';
import { connectorText, getConnector, policyFor } from '../../src/connectors/index.ts';

const webhookPath = process.env.LIVE_SLACK_WEBHOOK_PATH;
if (!webhookPath) {
  writeSync(
    2,
    'live slack: skipped, LIVE_SLACK_WEBHOOK_PATH is not set (docs/HUMAN_TODO.md section 9)\n',
  );
}

describe.skipIf(!webhookPath)('live slack', () => {
  it('posts the test message', async () => {
    const def = getConnector('slack');
    if (!def) throw new Error('slack connector missing');
    const op = def.operations.find((o) => o.key === 'post_message');
    if (!op) throw new Error('post_message missing');
    const { policy: _extra, ...req } = op.build({} as never, {
      text: connectorText('slack.testMessage'),
    });
    const res = await egressFromEnv().request(
      { ...req, secrets: def.deriveSecrets?.({ webhookPath: webhookPath as string }) },
      policyFor(def, {}),
    );
    expect(res.status).toBe(200);
    expect(new TextDecoder().decode(res.body).trim()).toBe('ok');
  });
});
