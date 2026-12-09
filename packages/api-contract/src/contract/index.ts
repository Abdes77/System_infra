// The tenant API (docs/ARCHITECTURE.md section 10), all under `/api/rpc`. Handlers implement it
// (packages/server), clients call it (runtime, builder, apps/client). Procedures are only added;
// `pnpm check:contract` guards removals and renames against the exported contracts.
import { ai } from './ai.ts';
import { billing } from './billing.ts';
import { branding } from './branding.ts';
import { builder } from './builder.ts';
import { config } from './config.ts';
import { connections } from './connections.ts';
import { domains } from './domains.ts';
import { me } from './me.ts';
import { members } from './members.ts';
import { org } from './org.ts';
import { records } from './records.ts';
import { signup } from './signup.ts';
import { tenants } from './tenants.ts';
import { workflows } from './workflows.ts';

export const contract = {
  me,
  tenants,
  signup,
  branding,
  config,
  records,
  members,
  org,
  builder,
  ai,
  domains,
  connections,
  workflows,
  billing,
};
export type TenantContract = typeof contract;
