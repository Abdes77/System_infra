// T12DS06: the delegation rule on publish and rollback, on a tenant in storage 2 (one row per
// object). The cases, and what they prove, are in `publish-delegation.cases.ts`.
import { publishDelegationCases } from './publish-delegation.cases.ts';

publishDelegationCases('storage 2');
