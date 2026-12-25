// The settings of the local PostgreSQL are in force on the server the tests run on, are made only
// on a throw-away server, and the report of a run can be read from it.
import { describe, expect, it } from 'vitest';
import {
  applySettings,
  currentSettings,
  databaseReport,
  SETTINGS,
  whyNotThrowaway,
} from './throwaway.mjs';

describe('the settings of a throw-away server', () => {
  it('are in force on the server of this run: no write waits for the disk', () => {
    expect(currentSettings()).toEqual(SETTINGS);
    expect(SETTINGS).toMatchObject({ fsync: 'off', synchronous_commit: 'off' });
    expect(applySettings()).toBeNull();
  });

  it('never let the server write the values of a statement into its log', () => {
    expect(currentSettings()).toMatchObject({
      log_parameter_max_length: '0',
      log_parameter_max_length_on_error: '0',
    });
  });

  it.each([
    [undefined, ['postgres', 'erp_test', 'erp_tpl_0'], null],
    ['localhost', ['postgres'], null],
    ['/var/run/postgresql', ['postgres'], null],
    ['db.example.test', ['postgres'], 'it is on another machine'],
    ['localhost', ['postgres', 'shop', 'erp_test'], 'it holds other databases (shop)'],
  ])('on host %s with %j: %s', (host, databases, why) => {
    expect(whyNotThrowaway({ host, databases })).toBe(why);
  });
});

it('the report names the settings, the checkpoints and the flushes', () => {
  expect(databaseReport()).toMatch(
    /^PostgreSQL since its start: fsync=off full_page_writes=off synchronous_commit=off; checkpoints \d+ timed, \d+ asked for, writing [\d.]+ s, flushing [\d.]+ s; log of changes \d+ MB, writing [\d.]+ s, flushing [\d.]+ s/,
  );
});
