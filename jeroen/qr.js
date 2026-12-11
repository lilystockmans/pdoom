/* ============================================================================
 * Minimal ISO 18004 QR Code Generator (Byte mode, ECC Level M, Versions 1..6)
 * Pure offline JavaScript, zero dependencies. Works on file:// and Node.
 * ============================================================================ */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PdoomQR = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // GF(256) with primitive polynomial 0x11d (x^8 + x^4 + x^3 + x^2 + 1)
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const root = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], root);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const res = new Array(ecCount).fill(0);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ res.shift();
      res.push(0);
      if (factor !== 0) {
        for (let j = 0; j < ecCount; j++) {
          res[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return res;
  }

  // Version tables for ECC Level M (1..6):
  // [version, size, totalDataCodewords, ecPerBlock, numBlocks, alignmentCenters]
  const VERSIONS_M = [
    { ver: 1, size: 21, dataCW: 16,  ecCW: 10, blocks: 1, align: [] },
    { ver: 2, size: 25, dataCW: 28,  ecCW: 16, blocks: 1, align: [6, 18] },
    { ver: 3, size: 29, dataCW: 44,  ecCW: 26, blocks: 1, align: [6, 22] },
    { ver: 4, size: 33, dataCW: 64,  ecCW: 18, blocks: 2, align: [6, 26] },
    { ver: 5, size: 37, dataCW: 86,  ecCW: 24, blocks: 2, align: [6, 30] },
    { ver: 6, size: 41, dataCW: 108, ecCW: 16, blocks: 4, align: [6, 34] }
  ];

  // Format information bits for ECC Level M (bits 00) and masks 0..7 (with 0x5412 XOR mask)
  const FORMAT_BITS_M = [
    0x5412, 0x5125, 0x5e7c, 0x5b4b,
    0x45f9, 0x40ce, 0x4f97, 0x4aa0
  ];

  function toUtf8Bytes(str) {
    if (typeof TextEncoder !== "undefined") {
      return Array.from(new TextEncoder().encode(str));
    }
    const bytes = [];
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      if (c < 0x80) bytes.push(c);
      else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return bytes;
  }

  function buildCodewords(bytes, spec) {
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };

    // Byte mode indicator (0100) + 8-bit char count (versions 1..9)
    pushBits(0b0100, 4);
    pushBits(bytes.length, 8);
    for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

    const maxBits = spec.dataCW * 8;
    const termLen = Math.min(4, maxBits - bits.length);
    pushBits(0, termLen);
    while (bits.length % 8 !== 0) bits.push(0);

    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      data.push(b);
    }

    const padBytes = [0xec, 0x11];
    let p = 0;
    while (data.length < spec.dataCW) {
      data.push(padBytes[p % 2]);
      p++;
    }

    // Split into equal blocks (all versions 1..6 ECC-M have evenly divisible blocks!)
    const blockSize = spec.dataCW / spec.blocks;
    const dataBlocks = [];
    const ecBlocks = [];
    for (let b = 0; b < spec.blocks; b++) {
      const slice = data.slice(b * blockSize, (b + 1) * blockSize);
      dataBlocks.push(slice);
      ecBlocks.push(rsEncode(slice, spec.ecCW));
    }

    // Interleave data codewords, then EC codewords
    const finalCW = [];
    for (let i = 0; i < blockSize; i++) {
      for (let b = 0; b < spec.blocks; b++) finalCW.push(dataBlocks[b][i]);
    }
    for (let i = 0; i < spec.ecCW; i++) {
      for (let b = 0; b < spec.blocks; b++) finalCW.push(ecBlocks[b][i]);
    }
    return finalCW;
  }

  function createEmptyMatrix(size) {
    return Array.from({ length: size }, () => new Int8Array(size).fill(-1));
  }

  function placeFinder(mat, isFunc, r0, c0) {
    const size = mat.length;
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        mat[r][c] = inOuter && (onBorder || inInner) ? 1 : 0;
        isFunc[r][c] = 1;
      }
    }
  }

  function placeAlignment(mat, isFunc, cr, cc) {
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const r = cr + dr;
        const c = cc + dc;
        const dist = Math.max(Math.abs(dr), Math.abs(dc));
        mat[r][c] = dist === 2 || dist === 0 ? 1 : 0;
        isFunc[r][c] = 1;
      }
    }
  }

  function writeFormatBits(mat, isFunc, maskIdx) {
    const size = mat.length;
    const bits = FORMAT_BITS_M[maskIdx];
    const getBit = (i) => (bits >>> i) & 1;

    // Top-left around finder
    const coords1 = [
      [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
      [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
    ];
    for (let i = 0; i < 15; i++) {
      const [r, c] = coords1[i];
      mat[r][c] = getBit(14 - i);
      isFunc[r][c] = 1;
    }

    // Bottom-left & top-right
    for (let i = 0; i < 7; i++) {
      mat[size - 1 - i][8] = getBit(14 - i);
      isFunc[size - 1 - i][8] = 1;
    }
    for (let i = 7; i < 15; i++) {
      mat[8][size - 15 + i] = getBit(14 - i);
      isFunc[8][size - 15 + i] = 1;
    }
  }

  function maskFn(maskIdx, r, c) {
    switch (maskIdx) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return false;
    }
  }

  function penaltyScore(mat) {
    const n = mat.length;
    let score = 0;
    // Rule 1: adjacent modules in row/col
    for (let r = 0; r < n; r++) {
      let run = 1;
      for (let c = 1; c < n; c++) {
        if (mat[r][c] === mat[r][c - 1]) {
          run++;
          if (run === 5) score += 3;
          else if (run > 5) score += 1;
        } else run = 1;
      }
    }
    for (let c = 0; c < n; c++) {
      let run = 1;
      for (let r = 1; r < n; r++) {
        if (mat[r][c] === mat[r - 1][c]) {
          run++;
          if (run === 5) score += 3;
          else if (run > 5) score += 1;
        } else run = 1;
      }
    }
    // Rule 2: 2x2 blocks
    for (let r = 0; r < n - 1; r++) {
      for (let c = 0; c < n - 1; c++) {
        const v = mat[r][c];
        if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) {
          score += 3;
        }
      }
    }
    // Rule 4: dark ratio balance
    let dark = 0;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (mat[r][c]) dark++;
    const pct = (dark * 100) / (n * n);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return score;
  }

  function encode(text) {
    let bytes = toUtf8Bytes(String(text || "https://p-doom.be"));
    if (bytes.length > 106) bytes = bytes.slice(0, 106);

    const spec = VERSIONS_M.find((v) => bytes.length + 2 <= v.dataCW) || VERSIONS_M[VERSIONS_M.length - 1];
    const codewords = buildCodewords(bytes, spec);
    const size = spec.size;

    const base = createEmptyMatrix(size);
    const isFunc = createEmptyMatrix(size).map((row) => row.fill(0));

    placeFinder(base, isFunc, 0, 0);
    placeFinder(base, isFunc, 0, size - 7);
    placeFinder(base, isFunc, size - 7, 0);

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      base[6][i] = i % 2 === 0 ? 1 : 0;
      isFunc[6][i] = 1;
      base[i][6] = i % 2 === 0 ? 1 : 0;
      isFunc[i][6] = 1;
    }

    // Alignment patterns
    for (let i = 0; i < spec.align.length; i++) {
      for (let j = 0; j < spec.align.length; j++) {
        const r = spec.align[i];
        const c = spec.align[j];
        if (isFunc[r][c]) continue;
        placeAlignment(base, isFunc, r, c);
      }
    }

    // Dark module
    base[size - 8][8] = 1;
    isFunc[size - 8][8] = 1;

    // Reserve format areas
    writeFormatBits(base, isFunc, 0);

    // Place data bits (right-to-left 2-column zigzag)
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let upward = true;
    for (let col = size - 1; col >= 1; col -= 2) {
      if (col === 6) col--;
      for (let step = 0; step < size; step++) {
        const r = upward ? size - 1 - step : step;
        for (let k = 0; k < 2; k++) {
          const c = col - k;
          if (isFunc[r][c]) continue;
          let bit = 0;
          if (bitIdx < totalBits) {
            bit = (codewords[bitIdx >> 3] >>> (7 - (bitIdx & 7))) & 1;
            bitIdx++;
          }
          base[r][c] = bit;
        }
      }
      upward = !upward;
    }

    // Evaluate all 8 masks & pick lowest penalty
    let bestMat = null;
    let bestPenalty = Infinity;
    for (let m = 0; m < 8; m++) {
      const cand = base.map((row) => Int8Array.from(row));
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (!isFunc[r][c] && maskFn(m, r, c)) cand[r][c] ^= 1;
        }
      }
      writeFormatBits(cand, isFunc, m);
      const pen = penaltyScore(cand);
      if (pen < bestPenalty) {
        bestPenalty = pen;
        bestMat = cand;
      }
    }

    return {
      version: spec.ver,
      size,
      modules: bestMat
    };
  }

  function toSvg(text, opts) {
    const qr = encode(text);
    const margin = (opts && typeof opts.margin === "number") ? opts.margin : 4;
    const fg = (opts && opts.fg) || "#000000";
    const bg = (opts && opts.bg) || "#ffffff";
    const dim = qr.size + margin * 2;
    let paths = "";
    for (let r = 0; r < qr.size; r++) {
      for (let c = 0; c < qr.size; c++) {
        if (qr.modules[r][c] === 1) {
          paths += `M${c + margin},${r + margin}h1v1h-1z`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${dim}" height="${dim}" fill="${bg}"/><path d="${paths}" fill="${fg}"/></svg>`;
  }

  return { encode, toSvg };
});
