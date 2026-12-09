/* Self-contained pure-JS GIF89a encoder with median-cut 256-color quantization & LZW compression. */
(function (global) {
  "use strict";

  function buildPalette(framesRgba) {
    // Sample pixels evenly across frames into RGB buckets for fast median-cut quantization.
    const counts = new Map();
    const totalFrames = framesRgba.length;
    const stride = totalFrames > 20 ? 12 : 8;
    for (let f = 0; f < totalFrames; f++) {
      const data = framesRgba[f];
      for (let i = 0; i < data.length; i += 4 * stride) {
        const r = data[i] >> 3;
        const g = data[i + 1] >> 3;
        const b = data[i + 2] >> 3;
        const key = (r << 10) | (g << 5) | b;
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    }

    const items = [];
    counts.forEach((count, key) => {
      items.push({
        r: ((key >> 10) & 31) * 8 + 4,
        g: ((key >> 5) & 31) * 8 + 4,
        b: (key & 31) * 8 + 4,
        count,
      });
    });

    if (!items.length) {
      const fallback = new Uint8Array(256 * 3);
      fallback[0] = 255; fallback[1] = 255; fallback[2] = 255;
      return fallback;
    }

    function makeBox(list) {
      let rMin = 255, rMax = 0, gMin = 255, gMax = 0, bMin = 255, bMax = 0, total = 0;
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (c.r < rMin) rMin = c.r;
        if (c.r > rMax) rMax = c.r;
        if (c.g < gMin) gMin = c.g;
        if (c.g > gMax) gMax = c.g;
        if (c.b < bMin) bMin = c.b;
        if (c.b > bMax) bMax = c.b;
        total += c.count;
      }
      return { list, rMin, rMax, gMin, gMax, bMin, bMax, total };
    }

    const boxes = [makeBox(items)];
    while (boxes.length < 256) {
      let bestIdx = -1;
      let bestScore = -1;
      for (let i = 0; i < boxes.length; i++) {
        const box = boxes[i];
        if (box.list.length < 2) continue;
        const range = Math.max(box.rMax - box.rMin, box.gMax - box.gMin, box.bMax - box.bMin);
        const score = range * Math.sqrt(box.total);
        if (score > bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
      if (bestIdx === -1) break;
      const box = boxes.splice(bestIdx, 1)[0];
      const dr = box.rMax - box.rMin;
      const dg = box.gMax - box.gMin;
      const db = box.bMax - box.bMin;
      const axis = dr >= dg && dr >= db ? "r" : dg >= db ? "g" : "b";
      box.list.sort((a, b) => a[axis] - b[axis]);
      let acc = 0;
      const half = box.total / 2;
      let split = 1;
      for (let i = 0; i < box.list.length - 1; i++) {
        acc += box.list[i].count;
        if (acc >= half) {
          split = i + 1;
          break;
        }
      }
      boxes.push(makeBox(box.list.slice(0, split)));
      boxes.push(makeBox(box.list.slice(split)));
    }

    const palette = new Uint8Array(256 * 3);
    for (let i = 0; i < boxes.length; i++) {
      const list = boxes[i].list;
      let rSum = 0, gSum = 0, bSum = 0, total = 0;
      for (let j = 0; j < list.length; j++) {
        const c = list[j];
        rSum += c.r * c.count;
        gSum += c.g * c.count;
        bSum += c.b * c.count;
        total += c.count;
      }
      palette[i * 3] = Math.round(rSum / total);
      palette[i * 3 + 1] = Math.round(gSum / total);
      palette[i * 3 + 2] = Math.round(bSum / total);
    }
    return palette;
  }

  function mapFrameToIndices(rgba, palette, cache) {
    const pixelCount = rgba.length >> 2;
    const indices = new Uint8Array(pixelCount);
    for (let p = 0, i = 0; p < pixelCount; p++, i += 4) {
      const r = rgba[i];
      const g = rgba[i + 1];
      const b = rgba[i + 2];
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      let idx = cache[key];
      if (idx === 0xffff) {
        let best = 0;
        let bestDist = Infinity;
        for (let c = 0; c < 256; c++) {
          const dr = r - palette[c * 3];
          const dg = g - palette[c * 3 + 1];
          const db = b - palette[c * 3 + 2];
          const d = dr * dr + dg * dg + db * db;
          if (d < bestDist) {
            bestDist = d;
            best = c;
            if (d === 0) break;
          }
        }
        cache[key] = best;
        idx = best;
      }
      indices[p] = idx;
    }
    return indices;
  }

  function lzwEncode(indices, minCodeSize) {
    const out = [];
    const clearCode = 1 << minCodeSize;
    const endCode = clearCode + 1;
    const maxDictSize = 4096;

    // Flat hash table for (prefix << 8 | suffix) -> code
    const tableSize = 5003;
    const keys = new Int32Array(tableSize);
    const vals = new Int16Array(tableSize);
    keys.fill(-1);

    let nextCode = endCode + 1;
    let codeSize = minCodeSize + 1;
    let bitBuf = 0;
    let bitCount = 0;
    const subBlock = [];

    function flushSubBlock() {
      if (!subBlock.length) return;
      out.push(subBlock.length);
      for (let i = 0; i < subBlock.length; i++) out.push(subBlock[i]);
      subBlock.length = 0;
    }

    function writeCode(code) {
      bitBuf |= code << bitCount;
      bitCount += codeSize;
      while (bitCount >= 8) {
        subBlock.push(bitBuf & 0xff);
        bitBuf >>= 8;
        bitCount -= 8;
        if (subBlock.length === 255) flushSubBlock();
      }
    }

    out.push(minCodeSize);
    writeCode(clearCode);

    if (indices.length > 0) {
      let prefix = indices[0];
      for (let i = 1; i < indices.length; i++) {
        const k = indices[i];
        const key = (prefix << 8) | k;
        let slot = ((key * 2654435761) >>> 0) % tableSize;
        let found = -1;
        while (keys[slot] !== -1) {
          if (keys[slot] === key) {
            found = vals[slot];
            break;
          }
          slot = (slot + 1) % tableSize;
        }
        if (found !== -1) {
          prefix = found;
        } else {
          writeCode(prefix);
          if (nextCode < maxDictSize) {
            keys[slot] = key;
            vals[slot] = nextCode;
            if (nextCode === (1 << codeSize) && codeSize < 12) codeSize++;
            nextCode++;
          } else {
            writeCode(clearCode);
            keys.fill(-1);
            nextCode = endCode + 1;
            codeSize = minCodeSize + 1;
          }
          prefix = k;
        }
      }
      writeCode(prefix);
    }

    writeCode(endCode);
    if (bitCount > 0) subBlock.push(bitBuf & 0xff);
    flushSubBlock();
    out.push(0); // block terminator
    return out;
  }

  function encodeGIF(width, height, framesRgba, delayMs) {
    const palette = buildPalette(framesRgba);
    const cache = new Uint16Array(32768);
    cache.fill(0xffff);

    const bytes = [];
    const pushStr = s => { for (let i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i)); };
    const pushU16 = n => { bytes.push(n & 0xff, (n >> 8) & 0xff); };

    // Header
    pushStr("GIF89a");
    // Logical Screen Descriptor
    pushU16(width);
    pushU16(height);
    bytes.push(0xf7, 0x00, 0x00); // Global color table flag=1, 8-bit color, size=256 (7)
    // Global Color Table
    for (let i = 0; i < palette.length; i++) bytes.push(palette[i]);

    // Netscape 2.0 Application Extension (infinite loop)
    bytes.push(0x21, 0xff, 0x0b);
    pushStr("NETSCAPE2.0");
    bytes.push(0x03, 0x01, 0x00, 0x00, 0x00);

    const delayCs = Math.max(2, Math.round(delayMs / 10));

    for (let f = 0; f < framesRgba.length; f++) {
      // Graphic Control Extension
      bytes.push(0x21, 0xf9, 0x04, 0x04); // dispose=none
      pushU16(delayCs);
      bytes.push(0x00, 0x00);

      // Image Descriptor
      bytes.push(0x2c);
      pushU16(0); pushU16(0);
      pushU16(width); pushU16(height);
      bytes.push(0x00); // no local color table

      const indices = mapFrameToIndices(framesRgba[f], palette, cache);
      const lzw = lzwEncode(indices, 8);
      for (let i = 0; i < lzw.length; i++) bytes.push(lzw[i]);
    }

    // Trailer
    bytes.push(0x3b);
    return new Blob([new Uint8Array(bytes)], { type: "image/gif" });
  }

  global.MiniGifEncoder = { encodeGIF };
})(window);
