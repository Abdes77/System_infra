// The networks of the allow-list tests: a case that holds one list against another (K1, "network:
// 3" and "network: 4") needs two that do not overlap, on every run.
import { expect, it } from 'vitest';
import { inRanges } from '../../src/network.ts';
import { randomNetwork } from './support.ts';

it('128 networks in a row have nothing in common, their addresses outside included', () => {
  const drawn = Array.from({ length: 128 }, randomNetwork);
  for (const net of drawn) {
    expect(inRanges(net.inside, [net.range]), net.inside).toBe(true);
    expect(inRanges(net.outside, [net.range]), net.outside).toBe(false);
  }
  const net24 = (address: string) => address.split('.').slice(0, 3).join('.');
  const nets = drawn.flatMap((net) => [net24(net.range), net24(net.outside)]);
  expect(new Set(nets).size).toBe(256);
});
