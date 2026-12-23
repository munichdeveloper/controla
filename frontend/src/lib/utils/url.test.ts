import { describe, expect, it } from 'vitest';
import { isHttpUrl } from '.';

describe('isHttpUrl', () => {
  it('accepts absolute http and https URLs', () => {
    for (const url of ['http://localhost:5678', 'HTTPS://n8n.example.com/path', 'http://my_n8n:5678']) {
      expect(isHttpUrl(url)).toBe(true);
    }
  });

  it('rejects other schemes and values without scheme', () => {
    for (const url of ['javascript:alert(1)//', 'data:text/html,x', 'file:///etc/passwd', 'n8n.example.com',
      '//n8n.example.com', 'http:n8n.example.com', 'http://', '', null, undefined]) {
      expect(isHttpUrl(url)).toBe(false);
    }
  });
});
