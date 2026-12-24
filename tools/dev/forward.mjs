// Passes one HTTP request on to a server of this machine and its answer back: the one forwarder of
// the local tools (tools/dev/region-router.mjs, tools/rehearse/proxy.mjs). Method, path, query,
// body and headers pass unchanged and streamed; nothing is retried and no redirect is followed.
import { request } from 'node:http';

/** Headers of one connection only (RFC 9110 7.6.1); not passed on. */
const HOP_BY_HOP = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
];

/** The raw header list without the hop-by-hop headers, order, case and repeats kept. */
function endToEnd(message, set) {
  const dropped = new Set(HOP_BY_HOP);
  // What `Connection` names goes too, but never what frames or addresses the message.
  for (const name of String(message.headers.connection ?? '').split(',')) {
    const lower = name.trim().toLowerCase();
    if (lower !== 'host' && lower !== 'content-length') dropped.add(lower);
  }
  for (const name of Object.keys(set)) dropped.add(name.toLowerCase());
  const kept = [];
  const raw = message.rawHeaders;
  for (let at = 0; at < raw.length; at += 2) {
    if (!dropped.has(raw[at].toLowerCase())) kept.push(raw[at], raw[at + 1]);
  }
  for (const [name, value] of Object.entries(set)) kept.push(name, value);
  return kept;
}

/**
 * Sends `req` to `target` (`{ host, port }`) and its answer to `res`.
 * - `agent`: the connections to use; one of its own by default.
 * - `requestHeaders`, `answerHeaders`: headers set on the way there and back, in place of what
 *   the message had under that name.
 * - `failed(error)`: called at most once, when the connection to the target fails; returns the text
 *   of the 502, which is sent when no answer has begun. A begun answer is cut instead.
 * - `done()`: called once when the exchange with the target is over, whatever its end.
 */
export function forwardRequest(
  req,
  res,
  target,
  { agent = false, requestHeaders = {}, answerHeaders = {}, failed, done = () => {} },
) {
  const headers = endToEnd(req, requestHeaders);
  // `node:http` frames a body by itself for some methods only. One of unknown length stays one, and
  // no body stays none.
  if (req.headers['transfer-encoding'] !== undefined) headers.push('Transfer-Encoding', 'chunked');
  else if (
    req.headers['content-length'] === undefined &&
    ['POST', 'PUT', 'PATCH'].includes(req.method)
  )
    headers.push('Content-Length', '0');
  let answer;
  const upstream = request({
    host: target.host,
    port: target.port,
    method: req.method,
    path: req.url,
    headers,
    agent,
  });
  upstream.on('close', done);
  upstream.on('error', (error) => {
    req.unpipe();
    req.resume();
    if (res.destroyed || answer?.complete) return;
    const text = failed(error);
    if (res.headersSent) return res.destroy();
    res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8', ...answerHeaders });
    res.end(`${text}\n`);
  });
  upstream.on('response', (incoming) => {
    answer = incoming;
    res.writeHead(incoming.statusCode, incoming.statusMessage, endToEnd(incoming, answerHeaders));
    // Sends the headers now. `flushHeaders` would write them as UTF-8 and so change every byte
    // above 127, which header values carry one to a character.
    res.write('', 'latin1');
    incoming.pipe(res);
    // A cut answer must not look whole to the caller.
    incoming.on('close', () => {
      if (!incoming.complete) res.destroy();
    });
  });
  // The caller went away before the answer was through.
  res.on('close', () => {
    if (!res.writableFinished) upstream.destroy();
  });
  req.on('error', () => upstream.destroy());
  req.pipe(upstream);
}
