(function (global) {
  'use strict';

  const PROC_W = 320;
  const PROC_H = 200;
  const BRICK_LEN_MM = 230;
  const BRICK_WID_MM = 110;
  const NOMINAL_BX = 22;
  const NOMINAL_BY = 22;
  const NOMINAL_BW = 276;
  const NOMINAL_BH = 156;

  /**
   * Deterministic PRNG (Mulberry32) so synthetic bricks remain reproducible.
   */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clampByte(v) {
    return v < 0 ? 0 : v > 255 ? 255 : v | 0;
  }

  /**
   * Draws a procedural burnt-clay masonry brick onto a 320x200 offscreen canvas.
   * Presets: baseline, pristine, lighting, hairline, spall, fracture, hidden_candidate, warped_efflorescence
   */
  function generateSyntheticBrick(kind) {
    const canvas = document.createElement('canvas');
    canvas.width = PROC_W;
    canvas.height = PROC_H;
    const ctx = canvas.getContext('2d');

    // Lab inspection bed background
    ctx.fillStyle = '#12171e';
    ctx.fillRect(0, 0, PROC_W, PROC_H);

    // Brick body bounds
    const bx = NOMINAL_BX;
    const by = NOMINAL_BY;
    const bw = NOMINAL_BW;
    const bh = NOMINAL_BH;
    const isWarped = kind === 'warped_efflorescence';

    function topProfileY(x) {
      if (!isWarped) return by;
      const u = Math.max(0, Math.min(1, (x - bx) / bw));
      return by - 5.2 * Math.sin(Math.PI * u);
    }

    function botProfileY(x) {
      if (!isWarped) return by + bh;
      const u = Math.max(0, Math.min(1, (x - bx) / bw));
      return by + bh - 3.8 * Math.sin(Math.PI * u);
    }

    function traceBrickPath(offsetX, offsetY) {
      ctx.beginPath();
      if (!isWarped) {
        ctx.rect(bx + offsetX, by + offsetY, bw, bh);
        return;
      }
      ctx.moveTo(bx + offsetX, topProfileY(bx) + offsetY);
      for (let x = bx + 4; x <= bx + bw; x += 4) {
        ctx.lineTo(x + offsetX, topProfileY(x) + offsetY);
      }
      ctx.lineTo(bx + bw + offsetX, botProfileY(bx + bw) + offsetY);
      for (let x = bx + bw - 4; x >= bx; x -= 4) {
        ctx.lineTo(x + offsetX, botProfileY(x) + offsetY);
      }
      ctx.closePath();
    }

    // Subtle drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    traceBrickPath(4, 5);
    ctx.fill();

    // Base burnt-clay gradient (with kiln hotspot gradient on warped_efflorescence)
    const grad = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
    if (kind === 'lighting') {
      grad.addColorStop(0, '#dc865f');
      grad.addColorStop(0.55, '#b65b38');
      grad.addColorStop(1, '#7c3822');
    } else if (isWarped) {
      grad.addColorStop(0, '#78321e');
      grad.addColorStop(0.42, '#b65b39');
      grad.addColorStop(0.78, '#cf764c');
      grad.addColorStop(1, '#984226');
    } else {
      grad.addColorStop(0, '#c0623f');
      grad.addColorStop(0.5, '#b45635');
      grad.addColorStop(1, '#9f472a');
    }
    ctx.fillStyle = grad;
    traceBrickPath(0, 0);
    ctx.fill();

    // Chamfer / beveled outer rim
    ctx.strokeStyle = 'rgba(255, 210, 185, 0.22)';
    ctx.lineWidth = 1.8;
    traceBrickPath(0, 0);
    ctx.stroke();

    // Recessed frog (indentation) with subtle stamp
    const fx = bx + 54;
    const fy = by + 44;
    const fw = bw - 108;
    const fh = bh - 88;
    ctx.fillStyle = 'rgba(78, 30, 18, 0.42)';
    ctx.fillRect(fx, fy, fw, fh);
    ctx.strokeStyle = 'rgba(55, 18, 10, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(fx, fy, fw, fh);

    ctx.fillStyle = 'rgba(65, 22, 12, 0.45)';
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('IS-1077', PROC_W / 2, PROC_H / 2);

    // Clay grain & kiln pores (shared base seed with slight per-sample variation)
    const rand = mulberry32(kind === 'baseline' ? 1077 : kind === 'pristine' ? 1078 : 1079);
    const img = ctx.getImageData(0, 0, PROC_W, PROC_H);
    const d = img.data;

    const brightShift = kind === 'lighting' ? 18 : kind === 'pristine' ? 5 : 0;

    for (let x = bx + 2; x < bx + bw - 2; x++) {
      const yMin = Math.ceil(topProfileY(x)) + 2;
      const yMax = Math.floor(botProfileY(x)) - 2;
      for (let y = yMin; y < yMax; y++) {
        const idx = (y * PROC_W + x) * 4;
        const grain = (rand() - 0.5) * 14;
        let lightBias = brightShift;
        if (kind === 'lighting') {
          // Strong directional spotlight on upper-left, shadow on lower-right
          const nx = (x - bx) / bw;
          const ny = (y - by) / bh;
          lightBias += (0.5 - nx) * 44 + (0.5 - ny) * 28;
        }
        d[idx] = clampByte(d[idx] + grain + lightBias);
        d[idx + 1] = clampByte(d[idx + 1] + grain * 0.7 + lightBias * 0.85);
        d[idx + 2] = clampByte(d[idx + 2] + grain * 0.55 + lightBias * 0.72);
      }
    }
    ctx.putImageData(img, 0, 0);

    // Inject structural & chemical defects for defect presets
    if (isWarped) {
      drawEfflorescencePatches(ctx, bx, by, bw, bh);
    } else if (kind === 'hairline') {
      drawJaggedCrack(ctx, 118, 30, 178, 165, 2.0, 2021);
      drawJaggedCrack(ctx, 148, 92, 195, 116, 1.3, 2029);
    } else if (kind === 'spall') {
      // Corner spall exposing pale/rough interior clay
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(246, 22);
      ctx.lineTo(298, 22);
      ctx.lineTo(298, 76);
      ctx.lineTo(274, 68);
      ctx.lineTo(256, 48);
      ctx.closePath();
      ctx.fillStyle = '#d49a79';
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = '#2d1109';
      ctx.stroke();

      // Secondary bottom edge chip
      ctx.beginPath();
      ctx.moveTo(74, 178);
      ctx.lineTo(118, 178);
      ctx.lineTo(106, 162);
      ctx.lineTo(82, 166);
      ctx.closePath();
      ctx.fillStyle = '#cf916f';
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (kind === 'fracture') {
      drawJaggedCrack(ctx, 94, 23, 128, 177, 4.2, 4041);
      drawJaggedCrack(ctx, 112, 88, 212, 134, 2.8, 4049);
      // Side spall pocket
      ctx.fillStyle = '#270f08';
      ctx.beginPath();
      ctx.ellipse(254, 132, 22, 13, 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#e0ab89';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    return ctx.getImageData(0, 0, PROC_W, PROC_H);
  }

  function drawJaggedCrack(ctx, x1, y1, x2, y2, width, seed) {
    const rand = mulberry32(seed);
    const steps = 22;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const jitter = i === 0 || i === steps ? 0 : (rand() - 0.5) * 14;
      const perpX = -(y2 - y1);
      const perpY = x2 - x1;
      const len = Math.hypot(perpX, perpY) || 1;
      pts.push({
        x: x1 + (x2 - x1) * t + (perpX / len) * jitter,
        y: y1 + (y2 - y1) * t + (perpY / len) * jitter
      });
    }

    // Light fracture rim
    ctx.beginPath();
    ctx.moveTo(pts[0].x + 1, pts[0].y + 1);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x + 1, pts[i].y + 1);
    ctx.strokeStyle = 'rgba(236, 188, 156, 0.48)';
    ctx.lineWidth = width + 1.5;
    ctx.stroke();

    // Dark crack core
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.strokeStyle = '#1f0b06';
    ctx.lineWidth = width;
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Renders irregular whitish soluble salt efflorescence crusts onto the clay body.
   */
  function drawEfflorescencePatches(ctx, bx, by, bw, bh) {
    const rand = mulberry32(3495);
    ctx.save();
    const clusters = [
      { cx: bx + 68, cy: by + 48, rx: 38, ry: 22 },
      { cx: bx + 178, cy: by + 114, rx: 48, ry: 26 },
      { cx: bx + 225, cy: by + 44, rx: 30, ry: 18 }
    ];
    clusters.forEach((c) => {
      for (let i = 0; i < 42; i++) {
        const ang = rand() * Math.PI * 2;
        const rad = Math.sqrt(rand());
        const px = c.cx + Math.cos(ang) * c.rx * rad;
        const py = c.cy + Math.sin(ang) * c.ry * rad;
        const r = 4 + rand() * 9;
        const alpha = 0.42 + rand() * 0.44;
        const lum = Math.round(224 + rand() * 24);
        ctx.fillStyle = `rgba(${lum}, ${lum - 3}, ${lum - 7}, ${alpha})`;
        ctx.beginPath();
        ctx.ellipse(px, py, r, r * (0.55 + rand() * 0.5), rand() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    ctx.restore();
  }

  /**
   * Scales any HTMLImageElement, HTMLVideoElement, or HTMLCanvasElement
   * into a center-cropped 320x200 ImageData frame.
   */
  function captureSourceToImageData(source) {
    const canvas = document.createElement('canvas');
    canvas.width = PROC_W;
    canvas.height = PROC_H;
    const ctx = canvas.getContext('2d');

    const sw = source.videoWidth || source.naturalWidth || source.width;
    const sh = source.videoHeight || source.naturalHeight || source.height;
    if (!sw || !sh) return ctx.getImageData(0, 0, PROC_W, PROC_H);

    // Cover-crop centered to preserve brick aspect ratio
    const targetAspect = PROC_W / PROC_H;
    const srcAspect = sw / sh;
    let sx = 0, sy = 0, sWidth = sw, sHeight = sh;
    if (srcAspect > targetAspect) {
      sWidth = sh * targetAspect;
      sx = (sw - sWidth) * 0.5;
    } else {
      sHeight = sw / targetAspect;
      sy = (sh - sHeight) * 0.5;
    }

    ctx.drawImage(source, sx, sy, sWidth, sHeight, 0, 0, PROC_W, PROC_H);
    return ctx.getImageData(0, 0, PROC_W, PROC_H);
  }

  /**
   * Computes per-channel RGB mean, std, and overall luminance mean/std.
   */
  function computeChannelStats(imgData) {
    const d = imgData.data;
    const n = PROC_W * PROC_H;
    const sum = [0, 0, 0];
    let lumSum = 0;

    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      sum[0] += r;
      sum[1] += g;
      sum[2] += b;
      lumSum += 0.299 * r + 0.587 * g + 0.114 * b;
    }

    const mean = [sum[0] / n, sum[1] / n, sum[2] / n];
    const lumMean = lumSum / n;
    const sq = [0, 0, 0];
    let lumSq = 0;

    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      sq[0] += (r - mean[0]) ** 2;
      sq[1] += (g - mean[1]) ** 2;
      sq[2] += (b - mean[2]) ** 2;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      lumSq += (lum - lumMean) ** 2;
    }

    return {
      mean,
      std: [Math.sqrt(sq[0] / n), Math.sqrt(sq[1] / n), Math.sqrt(sq[2] / n)],
      lumMean,
      lumStd: Math.sqrt(lumSq / n)
    };
  }

  /**
   * Mean/std lighting normalization aligning test image RGB stats to Reference Baseline.
   */
  function normalizeLighting(testImg, refStats, testStats) {
    const out = new ImageData(PROC_W, PROC_H);
    const src = testImg.data;
    const dst = out.data;
    const scale = [
      refStats.std[0] / Math.max(testStats.std[0], 8.0),
      refStats.std[1] / Math.max(testStats.std[1], 8.0),
      refStats.std[2] / Math.max(testStats.std[2], 8.0)
    ];

    for (let i = 0; i < src.length; i += 4) {
      dst[i] = clampByte((src[i] - testStats.mean[0]) * scale[0] + refStats.mean[0]);
      dst[i + 1] = clampByte((src[i + 1] - testStats.mean[1]) * scale[1] + refStats.mean[1]);
      dst[i + 2] = clampByte((src[i + 2] - testStats.mean[2]) * scale[2] + refStats.mean[2]);
      dst[i + 3] = 255;
    }
    return out;
  }

  function toGrayFloat(imgData) {
    const d = imgData.data;
    const gray = new Float32Array(PROC_W * PROC_H);
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      gray[p] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    }
    return gray;
  }

  function boxBlur3x3(arr) {
    const out = new Float32Array(PROC_W * PROC_H);
    for (let y = 1; y < PROC_H - 1; y++) {
      const row = y * PROC_W;
      for (let x = 1; x < PROC_W - 1; x++) {
        const idx = row + x;
        out[idx] = (
          arr[idx - PROC_W - 1] + arr[idx - PROC_W] + arr[idx - PROC_W + 1] +
          arr[idx - 1] + arr[idx] + arr[idx + 1] +
          arr[idx + PROC_W - 1] + arr[idx + PROC_W] + arr[idx + PROC_W + 1]
        ) / 9;
      }
    }
    return out;
  }

  /**
   * 3x3 Sobel edge-gradient magnitude extraction.
   */
  function computeSobelMagnitude(gray) {
    const mag = new Float32Array(PROC_W * PROC_H);
    for (let y = 1; y < PROC_H - 1; y++) {
      const row = y * PROC_W;
      for (let x = 1; x < PROC_W - 1; x++) {
        const i = row + x;
        const tl = gray[i - PROC_W - 1], tc = gray[i - PROC_W], tr = gray[i - PROC_W + 1];
        const ml = gray[i - 1],                               mr = gray[i + 1];
        const bl = gray[i + PROC_W - 1], bc = gray[i + PROC_W], br = gray[i + PROC_W + 1];

        const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
        const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
        mag[i] = Math.min(255, Math.sqrt(gx * gx + gy * gy) * 0.35);
      }
    }
    return mag;
  }

  function dilateMask(mask, radius) {
    const out = new Uint8Array(PROC_W * PROC_H);
    for (let y = radius; y < PROC_H - radius; y++) {
      for (let x = radius; x < PROC_W - radius; x++) {
        let hit = 0;
        for (let dy = -radius; dy <= radius && !hit; dy++) {
          const r = (y + dy) * PROC_W;
          for (let dx = -radius; dx <= radius; dx++) {
            if (mask[r + x + dx]) {
              hit = 1;
              break;
            }
          }
        }
        out[y * PROC_W + x] = hit;
      }
    }
    return out;
  }

  /**
   * 8-connected component labeling via iterative BFS.
   */
  function extractBoundingBoxes(mask, diffMap, edgeDeltaMap) {
    const visited = new Uint8Array(PROC_W * PROC_H);
    const queue = new Int32Array(PROC_W * PROC_H);
    const boxes = [];

    for (let y = 2; y < PROC_H - 2; y++) {
      for (let x = 2; x < PROC_W - 2; x++) {
        const start = y * PROC_W + x;
        if (!mask[start] || visited[start]) continue;

        let head = 0, tail = 0;
        queue[tail++] = start;
        visited[start] = 1;

        let minX = x, maxX = x, minY = y, maxY = y;
        let area = 0;
        let sumDiff = 0;
        let maxDiff = 0;
        let edgeHits = 0;

        while (head < tail) {
          const cur = queue[head++];
          const cx = cur % PROC_W;
          const cy = (cur / PROC_W) | 0;

          area++;
          const dv = diffMap[cur];
          sumDiff += dv;
          if (dv > maxDiff) maxDiff = dv;
          if (edgeDeltaMap[cur] > 28) edgeHits++;

          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;

          for (let dy = -1; dy <= 1; dy++) {
            const ny = cy + dy;
            if (ny < 2 || ny >= PROC_H - 2) continue;
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = cx + dx;
              if (nx < 2 || nx >= PROC_W - 2) continue;
              const nIdx = ny * PROC_W + nx;
              if (mask[nIdx] && !visited[nIdx]) {
                visited[nIdx] = 1;
                queue[tail++] = nIdx;
              }
            }
          }
        }

        if (area < 22) continue; // Suppress isolated texture speckle

        const w = maxX - minX + 1;
        const h = maxY - minY + 1;
        const aspect = Math.max(w, h) / Math.max(1, Math.min(w, h));
        const fillRatio = area / Math.max(1, w * h);
        const nearEdge = minX < 42 || maxX > PROC_W - 42 || minY < 42 || maxY > PROC_H - 42;

        let type = 'Surface Flaw';
        if ((aspect >= 2.1 || fillRatio < 0.38) && edgeHits > area * 0.22) {
          type = 'Crack';
        } else if (nearEdge && area > 95) {
          type = 'Spall / Chip';
        }

        const meanDiff = sumDiff / area;
        const compSeverity = Math.min(
          100,
          Math.round((area / 550) * 42 + (maxDiff / 160) * 32 + (meanDiff / 95) * 26)
        );

        boxes.push({
          id: boxes.length + 1,
          x: minX,
          y: minY,
          w,
          h,
          area,
          type,
          peakAnomaly: Math.round(maxDiff),
          severity: compSeverity
        });
      }
    }

    boxes.sort((a, b) => b.severity - a.severity);
    boxes.forEach((b, idx) => { b.id = idx + 1; });
    return boxes;
  }

  /**
   * Full Module 01 pipeline comparing rawTestImg against refImg.
   */
  function analyzeBrickVision(rawTestImg, refImg) {
    const refStats = computeChannelStats(refImg);
    const testStats = computeChannelStats(rawTestImg);
    const normTestImg = normalizeLighting(rawTestImg, refStats, testStats);

    const refGray = toGrayFloat(refImg);
    const normGray = toGrayFloat(normTestImg);

    const refBlur = boxBlur3x3(refGray);
    const testBlur = boxBlur3x3(normGray);

    const refSobel = computeSobelMagnitude(refGray);
    const testSobel = computeSobelMagnitude(normGray);

    const n = PROC_W * PROC_H;
    const diffMap = new Float32Array(n);
    const edgeDeltaMap = new Float32Array(n);
    const rawMask = new Uint8Array(n);

    let sumEdgeDelta = 0;
    let sumAnomaly = 0;
    let countInterior = 0;

    for (let y = 3; y < PROC_H - 3; y++) {
      const row = y * PROC_W;
      for (let x = 3; x < PROC_W - 3; x++) {
        const i = row + x;
        const intDiff = Math.abs(testBlur[i] - refBlur[i]);
        // Focus on sharp new edges (cracks/chips) while still capturing broad spall tone shifts
        const newEdge = Math.max(0, testSobel[i] - refSobel[i] * 1.15);
        const symEdge = Math.abs(testSobel[i] - refSobel[i]);
        const edgeDelta = 0.7 * newEdge + 0.3 * symEdge;

        const score = Math.min(255, 0.36 * intDiff + 0.64 * edgeDelta);
        diffMap[i] = score;
        edgeDeltaMap[i] = edgeDelta;

        sumEdgeDelta += edgeDelta;
        sumAnomaly += score;
        countInterior++;

        if (score > 40) {
          rawMask[i] = 1;
        }
      }
    }

    // Close tiny gaps along cracks before connected-component extraction
    const dilatedMask = dilateMask(rawMask, 1);
    const boxes = extractBoundingBoxes(dilatedMask, diffMap, edgeDeltaMap);

    let anomalousPixels = 0;
    for (let i = 0; i < n; i++) {
      if (rawMask[i]) anomalousPixels++;
    }

    const totalBrickArea = 276 * 156; // Nominal ROI area
    const anomalousPct = Math.min(100, (anomalousPixels / totalBrickArea) * 100);
    const meanEdgeDelta = sumEdgeDelta / Math.max(1, countInterior);
    const meanAnomaly = sumAnomaly / Math.max(1, countInterior);
    const maxBoxSeverity = boxes.length ? boxes[0].severity : 0;
    const maxBoxAreaRatio = boxes.length ? boxes[0].area / totalBrickArea : 0;

    // Visual Severity (0-100) calibrated for IS 1077 / ASTM C67
    const rawSeverity =
      anomalousPct * 5.2 +
      maxBoxSeverity * 0.48 +
      Math.max(0, meanEdgeDelta - 5.5) * 1.3 +
      Math.min(18, boxes.length * 4.5);

    const visualSeverity = Math.max(0, Math.min(100, Math.round(rawSeverity * 10) / 10));

    const bounds = detectBrickBounds(rawTestImg);
    const warpage = analyzeWarpage(rawTestImg, bounds);
    const efflorescence = analyzeEfflorescence(normTestImg, refImg, bounds);
    const firing = analyzeFiringUniformity(rawTestImg, refImg, bounds);

    return {
      width: PROC_W,
      height: PROC_H,
      rawTestImg,
      normTestImg,
      refImg,
      diffMap,
      rawMask,
      boxes,
      bounds,
      warpage,
      efflorescence,
      firing,
      metrics: {
        visualSeverity,
        boxCount: boxes.length,
        anomalousPct: Math.round(anomalousPct * 100) / 100,
        meanEdgeDelta: Math.round(meanEdgeDelta * 10) / 10,
        meanAnomaly: Math.round(meanAnomaly * 10) / 10,
        lightingDeltaMean: Math.round((testStats.lumMean - refStats.lumMean) * 10) / 10,
        lightingContrastRatio: Math.round((testStats.lumStd / Math.max(1, refStats.lumStd)) * 100) / 100,
        maxBoxAreaRatio
      }
    };
  }

  function pixelLum(data, pIdx) {
    const i = pIdx * 4;
    return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }

  function medianOf(arr) {
    const sorted = Array.from(arr).sort((a, b) => a - b);
    return sorted[sorted.length >> 1] || 0;
  }

  function movingMedian5(arr) {
    const out = new Float32Array(arr.length);
    for (let i = 0; i < arr.length; i++) {
      const win = [];
      for (let d = -2; d <= 2; d++) {
        const k = Math.max(0, Math.min(arr.length - 1, i + d));
        win.push(arr[k]);
      }
      out[i] = medianOf(win);
    }
    return out;
  }

  /**
   * Detects foreground brick body bounds & whether a distinct lab bed exists.
   */
  function detectBrickBounds(imgData) {
    const d = imgData.data;
    let borderSum = 0;
    let borderCount = 0;
    for (let x = 0; x < PROC_W; x++) {
      borderSum += pixelLum(d, x) + pixelLum(d, (PROC_H - 1) * PROC_W + x);
      borderCount += 2;
    }
    const bgLum = borderSum / borderCount;

    let centerSum = 0;
    let centerCount = 0;
    for (let y = 70; y < 130; y += 2) {
      for (let x = 90; x < 230; x += 2) {
        centerSum += pixelLum(d, y * PROC_W + x);
        centerCount++;
      }
    }
    const centerLum = centerSum / Math.max(1, centerCount);
    const hasLabBed = centerLum > bgLum + 22 && bgLum < 60;

    if (!hasLabBed) {
      return {
        hasLabBed: false,
        bgLum,
        threshLum: bgLum + 22,
        x0: NOMINAL_BX,
        x1: NOMINAL_BX + NOMINAL_BW - 1,
        y0: NOMINAL_BY,
        y1: NOMINAL_BY + NOMINAL_BH - 1
      };
    }

    const thresh = bgLum + 22;
    let x0 = NOMINAL_BX;
    let x1 = NOMINAL_BX + NOMINAL_BW - 1;
    const midY = PROC_H >> 1;
    for (let x = 4; x < PROC_W - 4; x++) {
      if (pixelLum(d, midY * PROC_W + x) > thresh && pixelLum(d, (midY - 12) * PROC_W + x) > thresh) {
        x0 = x;
        break;
      }
    }
    for (let x = PROC_W - 5; x > x0 + 40; x--) {
      if (pixelLum(d, midY * PROC_W + x) > thresh && pixelLum(d, (midY - 12) * PROC_W + x) > thresh) {
        x1 = x;
        break;
      }
    }

    return {
      hasLabBed: true,
      bgLum,
      threshLum: thresh,
      x0,
      x1,
      y0: NOMINAL_BY,
      y1: NOMINAL_BY + NOMINAL_BH - 1
    };
  }

  /**
   * Visual Warpage & Flatness Deviation Check (IS 3495 / ASTM C67)
   * Calibrated to a 230 mm x 110 mm modular brick.
   */
  function analyzeWarpage(imgData, bounds) {
    const d = imgData.data;
    const xStart = Math.max(4, bounds.x0 + 8);
    const xEnd = Math.min(PROC_W - 5, bounds.x1 - 8);
    const len = Math.max(12, xEnd - xStart + 1);
    const rawTop = new Float32Array(len);
    const rawBot = new Float32Array(len);
    const thresh = bounds.threshLum;

    for (let i = 0; i < len; i++) {
      const x = xStart + i;
      if (bounds.hasLabBed) {
        let topY = bounds.y0;
        for (let y = 3; y < PROC_H * 0.45; y++) {
          const l0 = pixelLum(d, (y - 1) * PROC_W + x);
          const l1 = pixelLum(d, y * PROC_W + x);
          const l2 = pixelLum(d, (y + 1) * PROC_W + x);
          if (l1 > thresh && l2 > thresh) {
            const frac = (thresh - l0) / Math.max(1, l1 - l0);
            topY = (y - 1) + Math.max(0, Math.min(1, frac));
            break;
          }
        }
        let botY = bounds.y1;
        for (let y = PROC_H - 4; y > PROC_H * 0.55; y--) {
          const l0 = pixelLum(d, (y + 1) * PROC_W + x);
          const l1 = pixelLum(d, y * PROC_W + x);
          const l2 = pixelLum(d, (y - 1) * PROC_W + x);
          if (l1 > thresh && l2 > thresh) {
            const frac = (thresh - l0) / Math.max(1, l1 - l0);
            botY = (y + 1) - Math.max(0, Math.min(1, frac));
            break;
          }
        }
        rawTop[i] = topY;
        rawBot[i] = botY;
      } else {
        // Full-bleed image fallback: strongest vertical edge gradient in top/bottom bands
        let bestTopY = 18;
        let bestTopG = -1;
        for (let y = 5; y < 46; y++) {
          const g = Math.abs(pixelLum(d, (y + 1) * PROC_W + x) - pixelLum(d, (y - 1) * PROC_W + x));
          if (g > bestTopG) { bestTopG = g; bestTopY = y; }
        }
        let bestBotY = PROC_H - 18;
        let bestBotG = -1;
        for (let y = PROC_H - 46; y < PROC_H - 5; y++) {
          const g = Math.abs(pixelLum(d, (y + 1) * PROC_W + x) - pixelLum(d, (y - 1) * PROC_W + x));
          if (g > bestBotG) { bestBotG = g; bestBotY = y; }
        }
        rawTop[i] = bestTopY;
        rawBot[i] = bestBotY;
      }
    }

    const topY = movingMedian5(rawTop);
    const botY = movingMedian5(rawBot);

    // Straight endpoint datum lines anchored via 5-sample endpoint medians
    const topL = medianOf(topY.subarray(0, 5));
    const topR = medianOf(topY.subarray(len - 5));
    const botL = medianOf(botY.subarray(0, 5));
    const botR = medianOf(botY.subarray(len - 5));

    const mmPerPx = BRICK_LEN_MM / Math.max(1, bounds.x1 - bounds.x0);
    const topDatum = new Float32Array(len);
    const botDatum = new Float32Array(len);

    let maxTopDevPx = 0;
    let maxTopIdx = 0;
    let maxBotDevPx = 0;
    let maxBotIdx = 0;

    for (let i = 0; i < len; i++) {
      const u = i / Math.max(1, len - 1);
      topDatum[i] = topL + (topR - topL) * u;
      botDatum[i] = botL + (botR - botL) * u;

      const dt = Math.abs(topY[i] - topDatum[i]);
      const db = Math.abs(botY[i] - botDatum[i]);
      if (dt > maxTopDevPx) { maxTopDevPx = dt; maxTopIdx = i; }
      if (db > maxBotDevPx) { maxBotDevPx = db; maxBotIdx = i; }
    }

    const useTop = maxTopDevPx >= maxBotDevPx;
    const maxPx = useTop ? maxTopDevPx : maxBotDevPx;
    const maxBowMm = Math.round(maxPx * mmPerPx * 100) / 100;

    let status = 'Pass';
    let level = 'ok';
    if (maxBowMm > 3.5) {
      status = 'Reject';
      level = 'danger';
    } else if (maxBowMm > 2.0) {
      status = 'Warning';
      level = 'warn';
    }

    return {
      xStart,
      xEnd,
      topY,
      botY,
      topDatum,
      botDatum,
      mmPerPx,
      brickDimsMm: `${BRICK_LEN_MM} x ${BRICK_WID_MM} mm`,
      maxBowMm,
      topBowMm: Math.round(maxTopDevPx * mmPerPx * 100) / 100,
      botBowMm: Math.round(maxBotDevPx * mmPerPx * 100) / 100,
      worstEdge: useTop ? 'Top Edge' : 'Bottom Edge',
      worstPoint: {
        x: xStart + (useTop ? maxTopIdx : maxBotIdx),
        edgeY: useTop ? topY[maxTopIdx] : botY[maxBotIdx],
        datumY: useTop ? topDatum[maxTopIdx] : botDatum[maxBotIdx]
      },
      status,
      level
    };
  }

  /**
   * Visual Efflorescence Salt Coverage % (IS 3495 Part 3)
   * Segments whitish soluble salt deposits using high-luminance + low-saturation thresholding.
   */
  function analyzeEfflorescence(testImg, refImg, bounds) {
    const td = testImg.data;
    const rd = refImg.data;
    const saltMask = new Uint8Array(PROC_W * PROC_H);

    // Reference clay body mean luminance & saturation
    let refLumSum = 0;
    let refSatSum = 0;
    let refCount = 0;
    for (let y = bounds.y0 + 4; y <= bounds.y1 - 4; y++) {
      for (let x = bounds.x0 + 4; x <= bounds.x1 - 4; x++) {
        const i = (y * PROC_W + x) * 4;
        const r = rd[i], g = rd[i + 1], b = rd[i + 2];
        const mx = Math.max(r, g, b);
        const mn = Math.min(r, g, b);
        refLumSum += 0.299 * r + 0.587 * g + 0.114 * b;
        refSatSum += mx > 0 ? (mx - mn) / mx : 0;
        refCount++;
      }
    }
    const refClayLum = refLumSum / Math.max(1, refCount);
    const refClaySat = refSatSum / Math.max(1, refCount);

    const lumThresh = Math.max(158, refClayLum + 32);
    const satThresh = Math.min(0.26, Math.max(0.16, refClaySat * 0.55));

    let bodyPixels = 0;
    let saltPixels = 0;

    for (let y = 4; y < PROC_H - 4; y++) {
      for (let x = 4; x < PROC_W - 4; x++) {
        const p = y * PROC_W + x;
        const i = p * 4;
        const r = td[i], g = td[i + 1], b = td[i + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;

        const inBrick = bounds.hasLabBed
          ? lum > bounds.threshLum && x >= bounds.x0 && x <= bounds.x1
          : x >= bounds.x0 && x <= bounds.x1 && y >= bounds.y0 && y <= bounds.y1;
        if (!inBrick) continue;

        bodyPixels++;
        const mx = Math.max(r, g, b);
        const mn = Math.min(r, g, b);
        const sat = mx > 0 ? (mx - mn) / mx : 0;

        if (lum >= lumThresh && sat <= satThresh && mn >= 135) {
          saltMask[p] = 1;
          saltPixels++;
        }
      }
    }

    const rawPct = (saltPixels / Math.max(1, bodyPixels)) * 100;
    const coveragePct = rawPct < 0.3 ? 0 : Math.round(rawPct * 10) / 10;

    let classification = 'Nil';
    let level = 'ok';
    if (coveragePct > 50) {
      classification = 'Heavy';
      level = 'danger';
    } else if (coveragePct >= 10) {
      classification = 'Moderate';
      level = 'warn';
    } else if (coveragePct > 0) {
      classification = 'Slight';
      level = 'ok';
    }

    return {
      saltMask,
      saltPixels,
      bodyPixels,
      coveragePct,
      classification,
      level,
      lumThresh: Math.round(lumThresh),
      satThresh: Math.round(satThresh * 100) / 100
    };
  }

  /**
   * Converts sRGB (0-255) to CIE L*a*b* (D65 reference white).
   */
  function rgbToLab(r, g, b) {
    function lin(c) {
      const v = c / 255;
      return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    }
    const rl = lin(r), gl = lin(g), bl = lin(b);
    const x = (rl * 0.4124 + gl * 0.3576 + bl * 0.1805) / 0.95047;
    const y = (rl * 0.2126 + gl * 0.7152 + bl * 0.0722) / 1.00000;
    const z = (rl * 0.0193 + gl * 0.1192 + bl * 0.9505) / 1.08883;

    function f(t) {
      return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
    }
    const fx = f(x), fy = f(y), fz = f(z);
    return {
      L: 116 * fy - 16,
      a: 500 * (fx - fy),
      b: 200 * (fy - fz)
    };
  }

  /**
   * Color & Kiln Firing Uniformity Test (CIE L*a*b* Delta-E) across a 4x2 spatial grid.
   */
  function analyzeFiringUniformity(rawTestImg, refImg, bounds) {
    const td = rawTestImg.data;
    const rd = refImg.data;
    const cols = 4;
    const rows = 2;
    const bx = bounds.x0 + 4;
    const by = bounds.y0 + 4;
    const bw = Math.max(40, bounds.x1 - bounds.x0 - 8);
    const bh = Math.max(30, bounds.y1 - bounds.y0 - 8);
    const cellW = bw / cols;
    const cellH = bh / rows;

    const zones = [];
    let sumDeltaE = 0;
    let sumDeltaL = 0;
    let minDE = Infinity;
    let maxDE = 0;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const zx = Math.round(bx + c * cellW);
        const zy = Math.round(by + r * cellH);
        const zw = Math.round(cellW);
        const zh = Math.round(cellH);

        let tR = 0, tG = 0, tB = 0;
        let rR = 0, rG = 0, rB = 0;
        let cnt = 0;

        for (let y = zy + 2; y < zy + zh - 2; y += 2) {
          for (let x = zx + 2; x < zx + zw - 2; x += 2) {
            const idx = (y * PROC_W + x) * 4;
            tR += td[idx]; tG += td[idx + 1]; tB += td[idx + 2];
            rR += rd[idx]; rG += rd[idx + 1]; rB += rd[idx + 2];
            cnt++;
          }
        }

        const n = Math.max(1, cnt);
        const testLab = rgbToLab(tR / n, tG / n, tB / n);
        const refLab = rgbToLab(rR / n, rG / n, rB / n);
        const dL = testLab.L - refLab.L;
        const da = testLab.a - refLab.a;
        const db = testLab.b - refLab.b;
        const deltaE = Math.sqrt(dL * dL + da * da + db * db);

        zones.push({
          id: zones.length + 1,
          row: r,
          col: c,
          x: zx,
          y: zy,
          w: zw,
          h: zh,
          L: Math.round(testLab.L * 10) / 10,
          dL: Math.round(dL * 10) / 10,
          deltaE: Math.round(deltaE * 10) / 10
        });

        sumDeltaE += deltaE;
        sumDeltaL += dL;
        if (deltaE < minDE) minDE = deltaE;
        if (deltaE > maxDE) maxDE = deltaE;
      }
    }

    const meanDeltaE = sumDeltaE / zones.length;
    const meanDeltaL = sumDeltaL / zones.length;
    const zoneSpread = maxDE - minDE;
    const uniformityPct = Math.max(
      0,
      Math.min(100, Math.round((100 - meanDeltaE * 1.85 - zoneSpread * 1.15) * 10) / 10)
    );

    let diagnosis = 'Uniformly Fired';
    let level = 'ok';
    if (meanDeltaE < 7.5 && zoneSpread < 6.5) {
      diagnosis = 'Uniformly Fired';
      level = 'ok';
    } else if (zoneSpread >= 6.5) {
      diagnosis = 'Uneven Kiln Hotspots';
      level = zoneSpread >= 13 ? 'danger' : 'warn';
    } else if (meanDeltaL >= 5.5) {
      diagnosis = 'Under-Fired / Chalky';
      level = 'warn';
    } else if (meanDeltaL <= -5.5) {
      diagnosis = 'Over-Fired / Vitrified';
      level = 'warn';
    } else {
      diagnosis = 'Uneven Kiln Hotspots';
      level = 'warn';
    }

    return {
      grid: { cols, rows },
      zones,
      meanDeltaE: Math.round(meanDeltaE * 10) / 10,
      maxDeltaE: Math.round(maxDE * 10) / 10,
      zoneSpread: Math.round(zoneSpread * 10) / 10,
      uniformityPct,
      diagnosis,
      level
    };
  }

  /**
   * Inferno-like color lookup for Diff Heatmap view.
   */
  function infernoColor(t) {
    const x = Math.max(0, Math.min(1, t));
    if (x < 0.25) {
      const k = x / 0.25;
      return [Math.round(11 + k * 48), Math.round(15 + k * 13), Math.round(38 + k * 75)];
    }
    if (x < 0.55) {
      const k = (x - 0.25) / 0.3;
      return [Math.round(59 + k * 109), Math.round(28 + k * 6), Math.round(113 - k * 28)];
    }
    if (x < 0.82) {
      const k = (x - 0.55) / 0.27;
      return [Math.round(168 + k * 67), Math.round(34 + k * 66), Math.round(85 - k * 51)];
    }
    const k = (x - 0.82) / 0.18;
    return [Math.round(235 + k * 17), Math.round(100 + k * 146), Math.round(34 + k * 117)];
  }

  /**
   * Renders selected Module 01 view ('boxes' | 'heatmap' | 'warpage' | 'salt' | 'firing' | 'raw') onto display canvas.
   */
  function renderVisionView(canvas, analysis, viewMode) {
    const ctx = canvas.getContext('2d');
    const off = document.createElement('canvas');
    off.width = PROC_W;
    off.height = PROC_H;
    const octx = off.getContext('2d');

    if (viewMode === 'raw' || viewMode === 'warpage' || viewMode === 'firing') {
      octx.putImageData(analysis.rawTestImg, 0, 0);
    } else if (viewMode === 'salt') {
      const overlay = new ImageData(
        new Uint8ClampedArray(analysis.normTestImg.data),
        PROC_W,
        PROC_H
      );
      const d = overlay.data;
      const saltMask = analysis.efflorescence.saltMask;
      for (let p = 0, i = 0; p < saltMask.length; p++, i += 4) {
        if (saltMask[p]) {
          d[i] = 72;
          d[i + 1] = 238;
          d[i + 2] = 255;
        } else {
          d[i] = clampByte(d[i] * 0.62);
          d[i + 1] = clampByte(d[i + 1] * 0.62);
          d[i + 2] = clampByte(d[i + 2] * 0.62);
        }
      }
      octx.putImageData(overlay, 0, 0);
    } else if (viewMode === 'heatmap') {
      const heatImg = new ImageData(PROC_W, PROC_H);
      const dst = heatImg.data;
      const diff = analysis.diffMap;
      for (let i = 0, p = 0; p < diff.length; p++, i += 4) {
        const norm = Math.min(1, diff[p] / 125);
        const [r, g, b] = infernoColor(norm);
        dst[i] = r;
        dst[i + 1] = g;
        dst[i + 2] = b;
        dst[i + 3] = 255;
      }
      octx.putImageData(heatImg, 0, 0);
    } else {
      // 'boxes': Normalized test image + crack anomaly overlay
      const overlay = new ImageData(
        new Uint8ClampedArray(analysis.normTestImg.data),
        PROC_W,
        PROC_H
      );
      const d = overlay.data;
      const mask = analysis.rawMask;
      const diff = analysis.diffMap;
      for (let p = 0, i = 0; p < mask.length; p++, i += 4) {
        if (mask[p]) {
          const boost = Math.min(1, diff[p] / 130);
          d[i] = clampByte(d[i] * 0.35 + 248 * (0.65 + 0.35 * boost));
          d[i + 1] = clampByte(d[i + 1] * 0.35 + 75 * (1 - boost * 0.4));
          d[i + 2] = clampByte(d[i + 2] * 0.3);
        }
      }
      octx.putImageData(overlay, 0, 0);
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(off, 0, 0, canvas.width, canvas.height);

    const sx = canvas.width / PROC_W;
    const sy = canvas.height / PROC_H;

    // Draw crisp vector bounding boxes in 'boxes' mode
    if (viewMode === 'boxes' && analysis.boxes.length > 0) {
      analysis.boxes.forEach((b) => {
        const rx = b.x * sx;
        const ry = b.y * sy;
        const rw = b.w * sx;
        const rh = b.h * sy;
        const color = b.severity >= 60 ? '#ff5c57' : '#f2b830';

        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.strokeRect(rx, ry, rw, rh);

        const tag = `#${b.id} ${b.type.toUpperCase()} (${b.area}px)`;
        ctx.font = 'bold 11px monospace';
        const tw = ctx.measureText(tag).width + 10;
        const ty = ry > 20 ? ry - 18 : ry + rh + 2;

        ctx.fillStyle = 'rgba(13, 17, 23, 0.9)';
        ctx.fillRect(rx, ty, tw, 16);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.strokeRect(rx, ty, tw, 16);

        ctx.fillStyle = color;
        ctx.fillText(tag, rx + 5, ty + 12);
        ctx.restore();
      });
    } else if (viewMode === 'warpage') {
      renderWarpageOverlay(ctx, analysis.warpage, sx, sy, canvas.width);
    } else if (viewMode === 'salt') {
      const eff = analysis.efflorescence;
      const badgeColor = eff.level === 'danger' ? '#ff6e68' : eff.level === 'warn' ? '#f3c458' : '#56e6ff';
      drawCanvasHudBadge(
        ctx,
        12,
        12,
        `SALT MASK (IS 3495 Pt.3): ${eff.coveragePct.toFixed(1)}% \u2022 ${eff.classification.toUpperCase()}`,
        badgeColor
      );
    } else if (viewMode === 'firing') {
      renderFiringOverlay(ctx, analysis.firing, sx, sy);
    }
  }

  function drawCanvasHudBadge(ctx, x, y, text, color) {
    ctx.save();
    ctx.font = 'bold 11px monospace';
    const w = ctx.measureText(text).width + 16;
    ctx.fillStyle = 'rgba(10, 14, 20, 0.9)';
    ctx.fillRect(x, y, w, 22);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x, y, w, 22);
    ctx.fillStyle = color;
    ctx.fillText(text, x + 8, y + 15);
    ctx.restore();
  }

  function renderWarpageOverlay(ctx, warp, sx, sy, canvasW) {
    ctx.save();
    const len = warp.topY.length;

    // 1. Ideal straight endpoint datum lines (top & bottom)
    ctx.strokeStyle = '#56d4dd';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(warp.xStart * sx, warp.topDatum[0] * sy);
    ctx.lineTo(warp.xEnd * sx, warp.topDatum[len - 1] * sy);
    ctx.moveTo(warp.xStart * sx, warp.botDatum[0] * sy);
    ctx.lineTo(warp.xEnd * sx, warp.botDatum[len - 1] * sy);
    ctx.stroke();
    ctx.setLineDash([]);

    // 2. Detected longitudinal edge contours
    const edgeColor = warp.level === 'danger' ? '#ff5c57' : warp.level === 'warn' ? '#f2b830' : '#4cd964';
    ctx.strokeStyle = edgeColor;
    ctx.lineWidth = 2.4;

    ctx.beginPath();
    for (let i = 0; i < len; i++) {
      const px = (warp.xStart + i) * sx;
      const py = warp.topY[i] * sy;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    ctx.beginPath();
    for (let i = 0; i < len; i++) {
      const px = (warp.xStart + i) * sx;
      const py = warp.botY[i] * sy;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // 3. Max deflection indicator caliper & marker
    const wx = warp.worstPoint.x * sx;
    const wyEdge = warp.worstPoint.edgeY * sy;
    const wyDatum = warp.worstPoint.datumY * sy;

    ctx.strokeStyle = '#fcf697';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(wx, wyDatum);
    ctx.lineTo(wx, wyEdge);
    ctx.stroke();

    ctx.fillStyle = '#fcf697';
    ctx.beginPath();
    ctx.arc(wx, wyEdge, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(wx, wyDatum, 3.5, 0, Math.PI * 2);
    ctx.fill();

    // Callout near max deflection
    const label = `MAX BOW: ${warp.maxBowMm.toFixed(2)} mm (${warp.worstEdge})`;
    ctx.font = 'bold 11px monospace';
    const tw = ctx.measureText(label).width + 12;
    const lx = Math.min(canvasW - tw - 10, Math.max(10, wx - tw / 2));
    const ly = wyEdge < 100 ? Math.max(40, wyEdge + 12) : Math.min(365, wyEdge - 28);
    ctx.fillStyle = 'rgba(10, 14, 20, 0.92)';
    ctx.fillRect(lx, ly, tw, 18);
    ctx.strokeStyle = '#fcf697';
    ctx.lineWidth = 1;
    ctx.strokeRect(lx, ly, tw, 18);
    ctx.fillStyle = '#fcf697';
    ctx.fillText(label, lx + 6, ly + 13);

    drawCanvasHudBadge(
      ctx,
      12,
      12,
      `WARPAGE (${warp.brickDimsMm}): ${warp.maxBowMm.toFixed(2)} mm \u2022 ${warp.status.toUpperCase()}`,
      edgeColor
    );
    ctx.restore();
  }

  function renderFiringOverlay(ctx, firing, sx, sy) {
    ctx.save();
    firing.zones.forEach((z) => {
      const rx = z.x * sx;
      const ry = z.y * sy;
      const rw = z.w * sx;
      const rh = z.h * sy;

      let color = '#4cd964';
      let fill = 'rgba(46, 160, 67, 0.14)';
      if (z.deltaE >= 13) {
        color = '#ff5c57';
        fill = 'rgba(248, 81, 73, 0.24)';
      } else if (z.deltaE >= 7.5) {
        color = '#f2b830';
        fill = 'rgba(210, 153, 34, 0.20)';
      }

      ctx.fillStyle = fill;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(rx, ry, rw, rh);

      ctx.fillStyle = 'rgba(10, 14, 20, 0.78)';
      ctx.fillRect(rx + 4, ry + 4, rw - 8, 30);
      ctx.font = 'bold 11px monospace';
      ctx.fillStyle = color;
      ctx.fillText(`Z${z.id} \u0394E:${z.deltaE.toFixed(1)}`, rx + 8, ry + 17);
      ctx.fillStyle = '#c9d6e5';
      ctx.font = '10px monospace';
      ctx.fillText(`L*:${z.L.toFixed(0)} (\u0394${z.dL >= 0 ? '+' : ''}${z.dL.toFixed(1)})`, rx + 8, ry + 30);
    });

    const hudColor = firing.level === 'danger' ? '#ff6e68' : firing.level === 'warn' ? '#f3c458' : '#6ce583';
    drawCanvasHudBadge(
      ctx,
      12,
      12,
      `FIRING UNIFORMITY: ${firing.uniformityPct.toFixed(1)}% \u2022 ${firing.diagnosis.toUpperCase()}`,
      hudColor
    );
    ctx.restore();
  }

  function renderImageDataToCanvas(canvas, imgData) {
    const off = document.createElement('canvas');
    off.width = imgData.width;
    off.height = imgData.height;
    off.getContext('2d').putImageData(imgData, 0, 0);
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
  }

  global.BrickVision = {
    PROC_W,
    PROC_H,
    generateSyntheticBrick,
    captureSourceToImageData,
    analyzeBrickVision,
    renderVisionView,
    renderImageDataToCanvas
  };
})(window);
