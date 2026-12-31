export const page = async () => {
  const engine = await import(`@erp/server/experiments`);
  return engine;
};
