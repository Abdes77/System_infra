// A procedure listed in QUOTA_SITES that exists without `meta.quota`.
const p = (meta: object) => ({ "~orpc": { meta, route: {}, errorMap: {} } });

export const QUOTA_SITES = {
  'records.count': ['records.create', 'records.importStart'],
  'storage.bytes': ['files.uploadStart'],
};

export const contract = {
  records: { create: p({ feature: 'core', scope: 'tenant' }) },
  files: { uploadStart: p({ feature: 'core', scope: 'tenant', quota: 'storage.bytes' }) },
};
