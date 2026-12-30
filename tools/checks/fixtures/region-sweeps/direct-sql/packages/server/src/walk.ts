export const PAGE = `
  select * from platform_api.sweep_tenants($1::uuid, $2::int)
`;
