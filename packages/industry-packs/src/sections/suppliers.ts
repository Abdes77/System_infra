// The section `suppliers`: which suppliers an industry works with, by purpose. A purpose may be
// missing. Which suppliers exist is not known here, so a key is judged by its form alone.
import { z } from 'zod';
import { PURPOSES } from '../lists.ts';
import { defineSection } from './define.ts';
import { laterTwins, refuse } from './helpers.ts';

const SUPPLIER_KEY = /^[a-z][a-z0-9_]{0,39}$/;

const supplierKeys = () =>
  z
    .array(z.string().regex(SUPPLIER_KEY))
    .max(10, { abort: true })
    .superRefine((keys, ctx) => {
      for (const index of laterTwins(keys)) refuse(ctx, 'duplicate', [index]);
    });

export const suppliers = defineSection(
  'suppliers',
  'suppliers',
  () => z.partialRecord(z.enum(PURPOSES), supplierKeys()),
  {},
);
