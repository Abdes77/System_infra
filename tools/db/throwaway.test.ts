// The settings of the local PostgreSQL are in force on the server the tests run on, are made only
// on a throw-away server of this machine, and the report of a run can be read from it.
import { describe, expect, it } from 'vitest';
import {
  applySettings,
  currentSettings,
  databaseReport,
  diskWaits,
  SETTINGS,
  whyNotThrowaway,
} from './throwaway.mjs';

describe('the settings of a throw-away server', () => {
  it('are in force on the server of this run, or the guard says why it keeps its own', () => {
    const said = applySettings();
    // On GitHub the server is always a throw-away one; a developer's may hold other databases.
    if (process.env.CI || said === null) expect(currentSettings()).toEqual(SETTINGS);
    else expect(said).toMatch(/^PostgreSQL keeps its own settings: /);
  });

  it('let no write wait for the disk and keep the values of parameters out of the log', () => {
    expect(SETTINGS).toMatchObject({
      fsync: 'off',
      synchronous_commit: 'off',
      full_page_writes: 'off',
      log_parameter_max_length: '0',
      log_parameter_max_length_on_error: '0',
    });
  });

  it.each([
    [{}, ['postgres', 'erp_test', 'erp_tpl_0'], null],
    [{ PGHOST: 'localhost', PGPORT: '5432' }, ['postgres'], null],
    [{ PGHOST: '/var/run/postgresql' }, ['postgres'], null],
    [{ PGHOST: 'db.example.test' }, [], 'PGHOST is "db.example.test", not a local host'],
    [
      { PGHOST: '/var/run/postgresql,db.example.test' },
      [],
      'PGHOST is "/var/run/postgresql,db.example.test", not a local host',
    ],
    [
      { PGHOST: 'localhost', PGHOSTADDR: '192.0.2.7' },
      [],
      'PGHOSTADDR is "192.0.2.7", not a local host',
    ],
    [{ PGSERVICE: 'prod' }, [], 'PGSERVICE is set'],
    [{ PGSERVICEFILE: '/etc/services' }, [], 'PGSERVICEFILE is set'],
    [{ PGPORT: '5433' }, [], 'PGPORT is "5433", not 5432'],
    [{}, ['postgres', 'shop', 'erp_test'], 'it holds other databases (shop)'],
  ])('with %j and the databases %j: %s', (env, databases, why) => {
    expect(whyNotThrowaway({ env, databases })).toBe(why);
  });
});

it('the report names the settings, the checkpoints and the writes, and the waits of this run', () => {
  const report =
    /^PostgreSQL: fsync=\w+ full_page_writes=\w+ synchronous_commit=\w+; since \d{4}-\d\d-\d\d \d\d:\d\d UTC checkpoints \d+ timed, \d+ asked for, writing [\d.]+ s, flushing [\d.]+ s; log of changes \d+ MB, writing [\d.]+ s, flushing [\d.]+ s/;
  expect(databaseReport()).toMatch(report);
  const before = diskWaits();
  const waits = /; in this run the machine stood still for its disk \d+\.\d s$/;
  if (before === null) expect(databaseReport(before)).not.toMatch(waits);
  else expect(databaseReport(before)).toMatch(waits);
});
