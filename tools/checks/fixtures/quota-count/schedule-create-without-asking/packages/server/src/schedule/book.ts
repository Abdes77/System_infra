export async function finish(input) {
  const record = await input.store.create(typeId, {});
  await askForRecords(tenantId);
  return record;
}
