// The query key of a module's settings. Not under `records`, so the device copy never stores them.

/** The params are part of the key with their names sorted, and null for an undefined one. */
export const moduleSettingsKey = (
  tenantId: string,
  module: string,
  params: Readonly<Record<string, unknown>> = {},
) =>
  [
    'moduleSettings',
    tenantId,
    module,
    Object.fromEntries(
      Object.keys(params)
        .sort()
        .map((name) => [name, params[name] ?? null]),
    ),
  ] as const;
