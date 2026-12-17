// The contract of the portal API (docs/design/part-20.md 4.3), served under `/api/rpc` of a portal
// host only. Every procedure starts from `portalProcedure` (`meta.ts`). The procedures come with
// their tracks (T20AS10 `portal.me`, `portal.profileSet`; T20B, T20D); the group is empty until then.
export const portalContract = {
  portal: {},
};

export type PortalContract = typeof portalContract;
