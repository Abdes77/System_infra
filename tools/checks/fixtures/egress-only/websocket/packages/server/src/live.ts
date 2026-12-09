export function open(url: string): WebSocket {
  return new WebSocket(url);
}
