import { describe, expect, it } from 'vitest';
import { dataCodewordCapacity, encodeQr } from './qr';

// Data codewords per version at level M (ISO/IEC 18004, table 7).
const DATA_CODEWORDS_M = [16, 28, 44, 64, 86, 108, 124, 154, 182, 216, 254, 290, 334, 365, 415, 453, 507, 563, 627, 669,
  714, 782, 860, 914, 1000, 1062, 1128, 1193, 1267, 1373, 1455, 1541, 1631, 1725, 1812, 1914, 1992, 2102, 2216, 2334];

const EXP: number[] = [];
const LOG: number[] = [];
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x <<= 1;
  if (x & 0x100) x ^= 0x11d;
}
const mul = (a: number, b: number) => (a === 0 || b === 0 ? 0 : EXP[(LOG[a] + LOG[b]) % 255]);

function alignmentCenters(version: number): number[] {
  if (version === 1) return [];
  const n = Math.floor(version / 7) + 2;
  const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (n * 2 - 2)) * 2;
  const result = [6];
  for (let pos = version * 4 + 10; result.length < n; pos -= step) result.splice(1, 0, pos);
  return result;
}

/** Independent reader: checks format bits, unmasks, verifies every Reed-Solomon block and returns the text. */
function decode(modules: boolean[][]): string {
  const size = modules.length;
  const version = (size - 17) / 4;
  const reserved = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const reserve = (x0: number, y0: number, w: number, h: number) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (x >= 0 && y >= 0 && x < size && y < size) reserved[y][x] = true;
  };
  reserve(0, 0, 9, 9); reserve(size - 8, 0, 8, 9); reserve(0, size - 8, 9, 8);
  reserve(6, 0, 1, size); reserve(0, 6, size, 1);
  const centers = alignmentCenters(version);
  centers.forEach((cx, i) => centers.forEach((cy, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === centers.length - 1) || (i === centers.length - 1 && j === 0)) return;
    reserve(cx - 2, cy - 2, 5, 5);
  }));
  if (version >= 7) { reserve(size - 11, 0, 3, 6); reserve(0, size - 11, 6, 3); }

  let format = 0;
  const order: Array<[number, number]> = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  order.forEach(([x, y], i) => { if (modules[y][x]) format |= 1 << i; });
  format ^= 0x5412;
  expect(format >> 13).toBe(0); // level M
  let rem = format >> 10;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  expect(format & 0x3ff).toBe(rem & 0x3ff);
  const mask = (format >> 10) & 7;
  // The second copy of the format information must match the first.
  let second = 0;
  for (let i = 0; i < 8; i++) if (modules[8][size - 1 - i]) second |= 1 << i;
  for (let i = 8; i < 15; i++) if (modules[size - 15 + i][8]) second |= 1 << i;
  expect(second ^ 0x5412).toBe(format);
  expect(modules[size - 8][8]).toBe(true);

  const bits: number[] = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
        if (reserved[y][x]) continue;
        const flip = [(x + y) % 2 === 0, y % 2 === 0, x % 3 === 0, (x + y) % 3 === 0,
          (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x * y) % 2 + (x * y) % 3 === 0,
          ((x * y) % 2 + (x * y) % 3) % 2 === 0, ((x + y) % 2 + (x * y) % 3) % 2 === 0][mask];
        bits.push(Number(modules[y][x] !== flip));
      }
    }
  }
  const raw = Math.floor(bits.length / 8);
  const codewords = Array.from({ length: raw }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((a, b) => (a << 1) | b, 0));

  // Block structure from the raw codeword count and the known ECC parameters.
  const dataTotal = DATA_CODEWORDS_M[version - 1];
  const eccTotal = raw - dataTotal;
  const blocksByVersion = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];
  const nBlocks = blocksByVersion[version - 1];
  const eccLen = eccTotal / nBlocks;
  const shortBlocks = nBlocks - (raw % nBlocks);
  const shortLen = Math.floor(raw / nBlocks);
  const blocks: number[][] = Array.from({ length: nBlocks }, () => []);
  let k = 0;
  for (let i = 0; i < shortLen - eccLen + 1; i++) {
    for (let b = 0; b < nBlocks; b++) {
      if (i === shortLen - eccLen && b < shortBlocks) continue;
      blocks[b].push(codewords[k++]);
    }
  }
  for (let i = 0; i < eccLen; i++) for (let b = 0; b < nBlocks; b++) blocks[b].push(codewords[k++]);
  expect(k).toBe(raw);

  const data: number[] = [];
  for (const block of blocks) {
    for (let i = 0; i < eccLen; i++) { // every syndrome of a valid RS codeword is zero
      let s = 0;
      for (const c of block) s = mul(s, EXP[i]) ^ c;
      expect(s).toBe(0);
    }
    data.push(...block.slice(0, block.length - eccLen));
  }
  const stream = data.flatMap(c => Array.from({ length: 8 }, (_, i) => (c >> (7 - i)) & 1));
  const read = (n: number) => stream.splice(0, n).reduce((a, b) => (a << 1) | b, 0);
  expect(read(4)).toBe(0b0100);
  const length = read(version < 10 ? 8 : 16);
  const out = Array.from({ length }, () => read(8));
  return new TextDecoder().decode(new Uint8Array(out));
}

describe('local QR encoder', () => {
  it('uses the standard data capacity for every version at level M', () => {
    DATA_CODEWORDS_M.forEach((capacity, i) => expect(dataCodewordCapacity(i + 1)).toBe(capacity));
  });

  it.each([
    'A',
    'otpauth://totp/Controla:test-user?secret=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA&issuer=Controla&algorithm=SHA1&digits=6&period=30',
    'otpauth://totp/Controla:' + 'ü€'.repeat(40) + '?secret=BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB&issuer=Controla',
    'x'.repeat(300),
    'y'.repeat(1000),
  ])('produces a readable symbol with valid error correction (%#)', text => {
    const modules = encodeQr(text);
    expect(modules.every(row => row.length === modules.length)).toBe(true);
    expect(decode(modules)).toBe(text);
  });

  it('draws the finder patterns', () => {
    const modules = encodeQr('A');
    expect(modules).toHaveLength(21);
    for (const [ox, oy] of [[0, 0], [14, 0], [0, 14]]) {
      expect(modules[oy][ox]).toBe(true);
      expect(modules[oy + 1][ox + 1]).toBe(false);
      expect(modules[oy + 3][ox + 3]).toBe(true);
      expect(modules[oy + 6][ox + 6]).toBe(true);
    }
  });

  it('rejects text beyond the maximum capacity', () => {
    expect(() => encodeQr('z'.repeat(3000))).toThrow(RangeError);
  });
});
