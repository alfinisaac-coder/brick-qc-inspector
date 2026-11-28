(function (global) {
  'use strict';

  const PROC_W = 320;
  const PROC_H = 200;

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
   * Presets: baseline, pristine, lighting, hairline, spall, fracture, hidden_candidate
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
    const bx = 22;
    const by = 22;
    const bw = 276;
    const bh = 156;

    // Subtle drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(bx + 4, by + 5, bw, bh);

    // Base burnt-clay gradient
    const grad = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
    if (kind === 'lighting') {
      grad.addColorStop(0, '#dc865f');
      grad.addColorStop(0.55, '#b65b38');
      grad.addColorStop(1, '#7c3822');
    } else {
      grad.addColorStop(0, '#c0623f');
      grad.addColorStop(0.5, '#b45635');
      grad.addColorStop(1, '#9f472a');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(bx, by, bw, bh);

    // Chamfer / beveled outer rim
    ctx.strokeStyle = 'rgba(255, 210, 185, 0.22)';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx + 1, by + 1, bw - 2, bh - 2);
    ctx.strokeStyle = 'rgba(42, 16, 10, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, bw, bh);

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

    for (let y = by + 2; y < by + bh - 2; y++) {
      for (let x = bx + 2; x < bx + bw - 2; x++) {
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

    // Inject structural defects for defect presets
    if (kind === 'hairline') {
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

    return {
      width: PROC_W,
      height: PROC_H,
      rawTestImg,
      normTestImg,
      refImg,
      diffMap,
      rawMask,
      boxes,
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
   * Renders selected Module 01 view ('boxes' | 'heatmap' | 'raw') onto display canvas.
   */
  function renderVisionView(canvas, analysis, viewMode) {
    const ctx = canvas.getContext('2d');
    const off = document.createElement('canvas');
    off.width = PROC_W;
    off.height = PROC_H;
    const octx = off.getContext('2d');

    if (viewMode === 'raw') {
      octx.putImageData(analysis.rawTestImg, 0, 0);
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

    // Draw crisp vector bounding boxes in 'boxes' mode
    if (viewMode === 'boxes' && analysis.boxes.length > 0) {
      const sx = canvas.width / PROC_W;
      const sy = canvas.height / PROC_H;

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
    }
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
