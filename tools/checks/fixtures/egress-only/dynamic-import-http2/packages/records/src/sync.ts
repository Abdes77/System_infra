export async function connect(url: string) {
  const http2 = await import('node:http2');
  return http2.connect(url);
}
