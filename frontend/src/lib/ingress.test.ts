import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createIngress } from '../../../deploy/ingress.mjs';

const servers: Server[] = [];

async function listen(server: Server) {
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>((resolve, reject) => {
    server.closeAllConnections();
    server.close(error => error ? reject(error) : resolve());
  })));
});

async function startIngress(trustedHops = 0) {
  const targetPort = await listen(createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(req.headers));
  }));
  return listen(createIngress({ targetPort, trustedHops }));
}

async function send(port: number, localAddress: string, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }>((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port, localAddress, path: '/api/auth/login',
      method: 'POST', headers }, res => {
      let body = '';
      res.setEncoding('utf8').on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end('not-a-real-password');
  });
}

describe('container client-IP boundary', () => {
  it('uses distinct socket addresses and replaces spoofed forwarding headers by default', async () => {
    const port = await startIngress();
    for (const ip of ['127.0.0.2', '127.0.0.3']) {
      const response = await send(port, ip, {
        'X-Forwarded-For': '198.51.100.9, 198.51.100.8',
        Forwarded: 'for=198.51.100.7',
        'X-Real-IP': '198.51.100.6',
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-Host': 'untrusted.example.test',
        // Hop-by-hop headers must not remove the verified XFF on the next proxy.
        Connection: 'close, x-forwarded-for',
      });
      expect(response.status).toBe(200);
      const forwarded = JSON.parse(response.body);
      expect(forwarded['x-forwarded-for']).toBe(ip);
      expect(forwarded.forwarded).toBeUndefined();
      expect(forwarded['x-real-ip']).toBeUndefined();
      expect(forwarded['x-forwarded-proto']).toBe('http');
      expect(forwarded['x-forwarded-host']).toBe(`127.0.0.1:${port}`);
    }
  });

  it('selects the real Traefik peer even when a browser supplied a spoofed prefix', async () => {
    const port = await startIngress(1);
    for (const ip of ['198.51.100.1', '198.51.100.2']) {
      for (const prefix of ['', '203.0.113.9, 203.0.113.8, ']) {
        const response = await send(port, '127.0.0.1', {
          'X-Forwarded-For': `${prefix}${ip}`,
          'X-Forwarded-Proto': 'https',
        });
        const forwarded = JSON.parse(response.body);
        expect(forwarded['x-forwarded-for']).toBe(ip);
        expect(forwarded['x-forwarded-proto']).toBe('https');
      }
    }
  });

  it('supports additional trusted proxies and falls back on malformed or incomplete chains', async () => {
    const port = await startIngress(2);
    const valid = await send(port, '127.0.0.1', {
      'X-Forwarded-For': '203.0.113.9, 198.51.100.1, 192.0.2.1',
    });
    expect(JSON.parse(valid.body)['x-forwarded-for']).toBe('198.51.100.1');
    for (const header of ['', '198.51.100.1', 'invalid, 192.0.2.1']) {
      const response = await send(port, '127.0.0.1', { 'X-Forwarded-For': header });
      expect(JSON.parse(response.body)['x-forwarded-for']).toBe('127.0.0.1');
    }
    expect(() => createIngress({ trustedHops: -1 })).toThrow();
    expect(() => createIngress({ trustedHops: NaN })).toThrow();
  });

  it('streams the login body and preserves Retry-After and session cookies', async () => {
    const targetPort = await listen(createServer((req, res) => {
      let body = '';
      req.setEncoding('utf8').on('data', chunk => { body += chunk; });
      req.on('end', () => {
        res.writeHead(429, { 'Retry-After': '900',
          'Set-Cookie': ['session=test-token; HttpOnly', 'XSRF-TOKEN=test-csrf-token'] });
        res.end(body);
      });
    }));
    const port = await listen(createIngress({ targetPort }));
    const response = await send(port, '127.0.0.1');
    expect(response.status).toBe(429);
    expect(response.headers['retry-after']).toBe('900');
    expect(response.headers['set-cookie']).toEqual([
      'session=test-token; HttpOnly', 'XSRF-TOKEN=test-csrf-token',
    ]);
    expect(response.body).toBe('not-a-real-password');
  });
});
