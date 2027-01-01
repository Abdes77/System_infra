export async function other() {
  await askForRecords(tenantId);
}
export async function createOnce(store, typeId, input) {
  // askForRecords(tenantId) is only named here.
  await store.create(typeId, input);
}
