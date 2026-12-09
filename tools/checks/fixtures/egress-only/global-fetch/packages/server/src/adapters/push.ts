export async function push(url: string): Promise<number> {
  const res = await fetch(url, { method: 'POST' });
  return res.status;
}
