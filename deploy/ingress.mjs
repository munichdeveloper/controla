import { createServer, request } from 'node:http';
import { isIP } from 'node:net';
import { pathToFileURL } from 'node:url';

function endToEndHeaders(headers) {
  const result = { ...headers };
  const connectionHeaders = String(headers.connection || '').toLowerCase().split(',').map(value => value.trim());
  for (const name of [...connectionHeaders, 'connection', 'proxy-connection', 'keep-alive',
    'transfer-encoding', 'te', 'trailer', 'upgrade', 'proxy-authenticate', 'proxy-authorization']) {
    delete result[name];
  }
  return result;
}

/** The container's public listener; Next.js and Spring remain private behind it. */
export function createIngress({ targetPort = 3001, trustedHops = 0 } = {}) {
  if (!Number.isSafeInteger(trustedHops) || trustedHops < 0) {
    throw new Error('CONTROLA_INGRESS_TRUSTED_HOPS must be a non-negative integer');
  }
  return createServer((incoming, outgoing) => {
    let clientIp = incoming.socket.remoteAddress;
    if (trustedHops > 0) {
      // Only the configured suffix belongs to the trusted proxy chain. Traefik
      // sanitizes/appends the real peer; a caller-controlled prefix is ignored.
      const addresses = String(incoming.headers['x-forwarded-for'] || '').split(',');
      const candidate = addresses.at(-trustedHops)?.trim();
      if (candidate && isIP(candidate)) clientIp = candidate;
    }
    if (clientIp?.startsWith('::ffff:') && isIP(clientIp.slice(7)) === 4) clientIp = clientIp.slice(7);

    const headers = endToEndHeaders(incoming.headers);
    // Replace, rather than append: Next's rewrite preserves an existing XFF.
    // Do not let alternate forwarding headers override this verified address.
    delete headers.forwarded;
    delete headers['x-real-ip'];
    delete headers['x-forwarded-port'];
    headers['x-forwarded-for'] = clientIp;
    headers['x-forwarded-host'] = incoming.headers.host;
    headers['x-forwarded-proto'] = trustedHops > 0 && incoming.headers['x-forwarded-proto'] === 'https'
      ? 'https' : 'http';

    const upstream = request({ hostname: '127.0.0.1', port: targetPort,
      method: incoming.method, path: incoming.url, headers }, response => {
      outgoing.writeHead(response.statusCode || 502, endToEndHeaders(response.headers));
      response.on('error', () => outgoing.destroy());
      response.pipe(outgoing);
    });
    upstream.on('error', () => {
      if (outgoing.headersSent) outgoing.destroy();
      else outgoing.writeHead(502).end('Upstream unavailable');
    });
    incoming.on('aborted', () => upstream.destroy());
    outgoing.on('close', () => { if (!outgoing.writableFinished) upstream.destroy(); });
    incoming.pipe(upstream);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createIngress({
    targetPort: Number(process.env.CONTROLA_NEXT_PORT || 3001),
    trustedHops: Number(process.env.CONTROLA_INGRESS_TRUSTED_HOPS || 0),
  }).listen(Number(process.env.PORT || 3000), process.env.FRONTEND_BIND_ADDRESS || '0.0.0.0');
}
