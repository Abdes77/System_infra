// The monitors the owner creates at the uptime service (docs/RUNBOOK.md, "Uptime from outside").
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const file = JSON.parse(readFileSync(join(__dirname, 'monitors.json'), 'utf8'));

describe('tools/uptime/monitors.json', () => {
  it('is exactly the monitors, heartbeats and status page of the design', () => {
    expect(file).toEqual({
      service: 'Better Stack',
      monitors: [
        {
          name: 'client-api-health',
          url: 'https://app.<domain>/api/health',
          intervalSeconds: 30,
          expectStatus: 200,
        },
        {
          name: 'admin-api-health',
          url: 'https://admin.<domain>/api/health',
          intervalSeconds: 30,
          expectStatus: 200,
        },
      ],
      heartbeats: [
        {
          name: 'nightly-copy',
          periodSeconds: 86400,
          graceSeconds: 10800,
          variable: 'BACKUP_HEARTBEAT_URL',
        },
        {
          name: 'restore-check',
          periodSeconds: 2764800,
          graceSeconds: 0,
          variable: 'BACKUP_VERIFY_HEARTBEAT_URL',
        },
        {
          name: 'standby-lag',
          periodSeconds: 60,
          graceSeconds: 60,
          variable: 'STANDBY_HEARTBEAT_URL',
        },
      ],
      statusPage: {
        host: 'status.<domain>',
        monitors: ['client-api-health', 'admin-api-health'],
      },
    });
  });

  it('keeps the periods in line with their words: 24 hours, 3 hours, 32 days', () => {
    const [nightly, restore] = file.heartbeats;
    expect(nightly.periodSeconds).toBe(24 * 3600);
    expect(nightly.graceSeconds).toBe(3 * 3600);
    expect(restore.periodSeconds).toBe(32 * 86400);
  });

  it('alerts on the standby after two minutes without a beat (design 2.6)', () => {
    const lag = file.heartbeats.find((h: { name: string }) => h.name === 'standby-lag');
    expect(lag.periodSeconds + lag.graceSeconds).toBe(2 * 60);
  });

  it('puts both health checks on the status page', () => {
    const names = file.monitors.map((m: { name: string }) => m.name);
    expect(file.statusPage.monitors).toEqual(names);
  });
});
