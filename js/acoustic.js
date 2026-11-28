(function (global) {
  'use strict';

  const DEFAULT_SR = 44100;
  const DURATION_SEC = 2.0;
  const FFT_SIZE = 16384;
  const LOW_HIGH_SPLIT_HZ = 1200;

  let sharedAudioCtx = null;

  function getAudioContext() {
    if (!sharedAudioCtx) {
      const Ctx = global.AudioContext || global.webkitAudioContext;
      if (Ctx) sharedAudioCtx = new Ctx();
    }
    return sharedAudioCtx;
  }

  /**
   * Generates a 2.0-second physically modeled masonry brick impact signal.
   * Profiles: 'crisp' | 'damped' | 'thud'
   */
  function generateSyntheticImpact(profile, sampleRate = DEFAULT_SR) {
    const len = Math.floor(sampleRate * DURATION_SEC);
    const samples = new Float32Array(len);
    const strikeIdx = Math.floor(sampleRate * 0.12); // 120ms pre-impact ambient floor

    const specs = {
      crisp: {
        noiseAmp: 0.004,
        clickAmp: 0.35,
        modes: [
          { freq: 1820, amp: 0.56, decay: 7.5 },
          { freq: 2940, amp: 0.42, decay: 9.2 },
          { freq: 4160, amp: 0.26, decay: 12.0 },
          { freq: 640, amp: 0.11, decay: 26.0 }
        ]
      },
      damped: {
        noiseAmp: 0.005,
        clickAmp: 0.28,
        modes: [
          { freq: 1080, amp: 0.44, decay: 18.5 },
          { freq: 1740, amp: 0.29, decay: 24.0 },
          { freq: 430, amp: 0.36, decay: 28.0 },
          { freq: 2480, amp: 0.09, decay: 36.0 }
        ]
      },
      thud: {
        noiseAmp: 0.0055,
        clickAmp: 0.22,
        modes: [
          { freq: 215, amp: 0.66, decay: 42.0 },
          { freq: 375, amp: 0.44, decay: 54.0 },
          { freq: 590, amp: 0.20, decay: 72.0 },
          { freq: 1320, amp: 0.04, decay: 95.0 }
        ]
      }
    };

    const cfg = specs[profile] || specs.crisp;

    // Deterministic pseudo-random ambient noise
    let seed = profile === 'crisp' ? 311 : profile === 'damped' ? 622 : 933;
    function nextRand() {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed / 4294967296) * 2 - 1;
    }

    for (let i = 0; i < len; i++) {
      let val = nextRand() * cfg.noiseAmp;
      if (i >= strikeIdx) {
        const t = (i - strikeIdx) / sampleRate;
        // Short mallet contact transient
        if (t < 0.003) {
          val += cfg.clickAmp * Math.exp(-t * 1400) * nextRand();
        }
        for (let m = 0; m < cfg.modes.length; m++) {
          const mode = cfg.modes[m];
          val += mode.amp * Math.exp(-mode.decay * t) * Math.sin(2 * Math.PI * mode.freq * t);
        }
      }
      samples[i] = Math.max(-0.98, Math.min(0.98, val));
    }

    return { samples, sampleRate };
  }

  /**
   * Plays a Float32Array buffer through Web Audio API if permitted by user gesture.
   */
  async function playAudioBuffer(samples, sampleRate) {
    const ctx = getAudioContext();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const buf = ctx.createBuffer(1, samples.length, sampleRate);
      buf.copyToChannel(samples, 0);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const gain = ctx.createGain();
      gain.gain.value = 0.42;
      src.connect(gain);
      gain.connect(ctx.destination);
      src.start();
    } catch (_err) {
      // Ignore autoplay blocks during non-gesture initialization
    }
  }

  /**
   * In-place Cooley-Tukey radix-2 FFT.
   */
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        let tmp = re[i]; re[i] = re[j]; re[j] = tmp;
        tmp = im[i]; im[i] = im[j]; im[j] = tmp;
      }
    }

    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len;
      const wlenRe = Math.cos(ang);
      const wlenIm = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let wRe = 1;
        let wIm = 0;
        const half = len >> 1;
        for (let j = 0; j < half; j++) {
          const uRe = re[i + j];
          const uIm = im[i + j];
          const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
          const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
          re[i + j] = uRe + vRe;
          im[i + j] = uIm + vIm;
          re[i + j + half] = uRe - vRe;
          im[i + j + half] = uIm - vIm;
          const nextWRe = wRe * wlenRe - wIm * wlenIm;
          wIm = wRe * wlenIm + wIm * wlenRe;
          wRe = nextWRe;
        }
      }
    }
  }

  /**
   * Extracts aligned envelope & FFT spectrum from a single 2s impact recording.
   */
  function extractSingleTap(rawSamples, sampleRate) {
    const n = rawSamples.length;
    const samples = new Float32Array(n);
    let mean = 0;
    for (let i = 0; i < n; i++) mean += rawSamples[i];
    mean /= Math.max(1, n);
    for (let i = 0; i < n; i++) samples[i] = rawSamples[i] - mean;

    // Frame RMS (5ms hop, 10ms window) for onset and noise floor
    const hop = Math.max(32, Math.floor(sampleRate * 0.005));
    const win = Math.max(64, Math.floor(sampleRate * 0.01));
    const numFrames = Math.max(1, Math.floor((n - win) / hop));
    const rmsFrames = new Float32Array(numFrames);

    let peakIdx = 0;
    let peakRms = 0;
    for (let f = 0; f < numFrames; f++) {
      const start = f * hop;
      let sumSq = 0;
      for (let k = 0; k < win; k++) {
        const s = samples[start + k];
        sumSq += s * s;
      }
      const r = Math.sqrt(sumSq / win);
      rmsFrames[f] = r;
      if (r > peakRms) {
        peakRms = r;
        peakIdx = f;
      }
    }

    // Noise floor from 25th percentile of frame RMS
    const sorted = Array.from(rmsFrames).sort((a, b) => a - b);
    const noiseRms = sorted[Math.floor(sorted.length * 0.25)] || 1e-6;
    const snrDb = 20 * Math.log10(Math.max(peakRms, 1e-6) / Math.max(noiseRms, 1e-6));

    // Aligned ring-down envelope over 600ms post-peak (120 steps @ 5ms)
    const envLen = Math.min(120, numFrames - peakIdx);
    const normEnv = new Float32Array(120);
    for (let i = 0; i < 120; i++) {
      const val = i < envLen ? rmsFrames[peakIdx + i] : noiseRms;
      normEnv[i] = val / Math.max(peakRms, 1e-6);
    }

    // Compute FFT starting just before transient onset
    const onsetSample = Math.max(0, peakIdx * hop - Math.floor(sampleRate * 0.005));
    const re = new Float32Array(FFT_SIZE);
    const im = new Float32Array(FFT_SIZE);
    const avail = Math.min(FFT_SIZE, n - onsetSample);
    for (let i = 0; i < avail; i++) {
      const hann = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (avail - 1)));
      re[i] = samples[onsetSample + i] * hann;
    }
    fft(re, im);

    const halfBins = FFT_SIZE / 2;
    const magSpectrum = new Float32Array(halfBins);
    for (let k = 0; k < halfBins; k++) {
      magSpectrum[k] = Math.hypot(re[k], im[k]) / avail;
    }

    return {
      samples,
      sampleRate,
      rmsFrames,
      hop,
      peakIdx,
      peakRms,
      noiseRms,
      snrDb,
      normEnv,
      magSpectrum
    };
  }

  /**
   * Computes DSP metrics and Acoustic Severity from a single tap or 3-tap average.
   */
  function computeAcousticAnalysis(taps, useAveraging) {
    if (!taps || taps.length === 0) return null;

    const activeTaps = useAveraging && taps.length > 1 ? taps : [taps[taps.length - 1]];
    const sampleRate = activeTaps[0].sampleRate;
    const halfBins = activeTaps[0].magSpectrum.length;

    const avgSpectrum = new Float32Array(halfBins);
    const avgEnv = new Float32Array(120);
    let snrSum = 0;
    let peakSum = 0;

    for (let t = 0; t < activeTaps.length; t++) {
      const tap = activeTaps[t];
      snrSum += tap.snrDb;
      peakSum += tap.peakRms;
      for (let k = 0; k < halfBins; k++) {
        avgSpectrum[k] += tap.magSpectrum[k] / activeTaps.length;
      }
      for (let e = 0; e < 120; e++) {
        avgEnv[e] += tap.normEnv[e] / activeTaps.length;
      }
    }

    const avgSnrDb = snrSum / activeTaps.length;
    const avgPeak = peakSum / activeTaps.length;
    const snrValid = avgSnrDb >= 15.0 && avgPeak > 0.015;

    // Spectral Centroid & High/Low Energy Ratio across 80 Hz - 6000 Hz
    const df = sampleRate / FFT_SIZE;
    let weightedFreqSum = 0;
    let magSum = 0;
    let lowEnergy = 0;
    let highEnergy = 0;

    const minBin = Math.max(1, Math.floor(80 / df));
    const maxBin = Math.min(halfBins - 1, Math.ceil(6000 / df));

    for (let k = minBin; k <= maxBin; k++) {
      const freq = k * df;
      const mag = avgSpectrum[k];
      const energy = mag * mag;
      weightedFreqSum += freq * mag;
      magSum += mag;
      if (freq < LOW_HIGH_SPLIT_HZ) {
        lowEnergy += energy;
      } else {
        highEnergy += energy;
      }
    }

    const spectralCentroidHz = magSum > 1e-12 ? weightedFreqSum / magSum : 0;
    const hiLoRatio = highEnergy / Math.max(lowEnergy, 1e-12);

    // Ring-down decay time (-20 dB crossing in ms, 5ms per env step)
    let decayMs = 600;
    let consecutiveBelow = 0;
    for (let i = 1; i < avgEnv.length; i++) {
      const db = 20 * Math.log10(Math.max(avgEnv[i], 1e-5));
      if (db <= -20) {
        consecutiveBelow++;
        if (consecutiveBelow >= 2) {
          decayMs = (i - 1) * 5;
          break;
        }
      } else {
        consecutiveBelow = 0;
      }
    }

    // Continuous Acoustic Severity Score (0-100)
    // Healthy Class 1 brick: Centroid >= 1750 Hz, Decay >= 200 ms, Hi/Lo >= 1.5
    const centroidPenalty = Math.max(0, Math.min(44, ((1750 - spectralCentroidHz) / 1350) * 44));
    const decayPenalty = Math.max(0, Math.min(34, ((210 - decayMs) / 165) * 34));
    const ratioPenalty = Math.max(0, Math.min(22, ((1.4 - Math.min(1.4, hiLoRatio)) / 1.35) * 22));
    const acousticSeverity = Math.max(0, Math.min(100, Math.round((centroidPenalty + decayPenalty + ratioPenalty) * 10) / 10));

    return {
      tapCountUsed: activeTaps.length,
      displayTap: activeTaps[activeTaps.length - 1],
      avgSpectrum,
      avgEnv,
      sampleRate,
      metrics: {
        spectralCentroidHz: Math.round(spectralCentroidHz),
        decayMs: Math.round(decayMs),
        hiLoRatio: Math.round(hiLoRatio * 100) / 100,
        snrDb: Math.round(avgSnrDb * 10) / 10,
        snrValid,
        acousticSeverity
      }
    };
  }

  /**
   * Captures 2.0 seconds of live microphone audio via Web Audio API.
   */
  async function captureLiveMicTap(onProgress) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Microphone API unavailable in this browser context.');
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false
      }
    });

    const ctx = getAudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const sampleRate = ctx.sampleRate;
    const totalSamples = Math.floor(sampleRate * DURATION_SEC);
    const buffer = new Float32Array(totalSamples);
    let offset = 0;

    return new Promise((resolve, reject) => {
      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(2048, 1, 1);
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;

      processor.onaudioprocess = (ev) => {
        const input = ev.inputBuffer.getChannelData(0);
        const remaining = totalSamples - offset;
        const copyLen = Math.min(remaining, input.length);
        buffer.set(input.subarray(0, copyLen), offset);
        offset += copyLen;

        if (onProgress) {
          onProgress(Math.min(1, offset / totalSamples));
        }

        if (offset >= totalSamples) {
          cleanup();
          resolve({ samples: buffer, sampleRate });
        }
      };

      function cleanup() {
        try {
          processor.disconnect();
          silentGain.disconnect();
          source.disconnect();
          stream.getTracks().forEach((t) => t.stop());
        } catch (_e) {
          // Ignore disconnect errors
        }
      }

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);

      setTimeout(() => {
        if (offset < totalSamples) {
          cleanup();
          reject(new Error('Microphone capture timed out.'));
        }
      }, 3500);
    });
  }

  /**
   * Renders Time-Domain Waveform & -20 dB Ring-Down Envelope.
   */
  function renderWaveformCanvas(canvas, analysis) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle grid
    ctx.strokeStyle = '#1b2430';
    ctx.lineWidth = 1;
    for (let x = 0; x <= w; x += w / 8) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();

    const tap = analysis.displayTap;
    const samples = tap.samples;
    const startSample = Math.max(0, tap.peakIdx * tap.hop - Math.floor(tap.sampleRate * 0.04));
    const viewSamples = Math.min(samples.length - startSample, Math.floor(tap.sampleRate * 0.6));

    // Waveform
    ctx.strokeStyle = '#388bfd';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let px = 0; px < w; px++) {
      const sStart = startSample + Math.floor((px / w) * viewSamples);
      const sEnd = Math.min(samples.length, startSample + Math.floor(((px + 1) / w) * viewSamples));
      let minV = 1, maxV = -1;
      for (let s = sStart; s < sEnd; s++) {
        if (samples[s] < minV) minV = samples[s];
        if (samples[s] > maxV) maxV = samples[s];
      }
      const y1 = (0.5 - maxV * 0.44) * h;
      const y2 = (0.5 - minV * 0.44) * h;
      ctx.moveTo(px, y1);
      ctx.lineTo(px, y2);
    }
    ctx.stroke();

    // Averaged Ring-Down Envelope overlay (aligned from peak)
    const env = analysis.avgEnv;
    const peakOffsetPx = (0.04 / 0.6) * w;
    ctx.strokeStyle = '#e87a38';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < env.length; i++) {
      const tSec = i * 0.005;
      const x = peakOffsetPx + (tSec / 0.6) * w;
      if (x > w) break;
      const y = (0.5 - env[i] * 0.44) * h;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Decay Time marker
    const decayX = peakOffsetPx + (analysis.metrics.decayMs / 1000 / 0.6) * w;
    if (decayX <= w) {
      ctx.strokeStyle = '#2ea043';
      ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(decayX, 8); ctx.lineTo(decayX, h - 8); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#6ce583';
      ctx.font = 'bold 11px monospace';
      ctx.fillText(`-20dB: ${analysis.metrics.decayMs} ms`, Math.min(w - 110, decayX + 5), 18);
    }
  }

  /**
   * Renders FFT Magnitude Spectrum (80 Hz - 6000 Hz) with Centroid & Split line.
   */
  function renderSpectrumCanvas(canvas, analysis) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const maxFreq = 6000;
    const splitX = (LOW_HIGH_SPLIT_HZ / maxFreq) * w;

    // Low vs High frequency band shading
    ctx.fillStyle = 'rgba(248, 81, 73, 0.06)';
    ctx.fillRect(0, 0, splitX, h);
    ctx.fillStyle = 'rgba(46, 160, 67, 0.06)';
    ctx.fillRect(splitX, 0, w - splitX, h);

    // Grid
    ctx.strokeStyle = '#1b2430';
    ctx.lineWidth = 1;
    for (let f = 1000; f < maxFreq; f += 1000) {
      const x = (f / maxFreq) * w;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h - 18); ctx.stroke();
      ctx.fillStyle = '#7b8ba1';
      ctx.font = '10px monospace';
      ctx.fillText(`${f / 1000}k`, x + 3, h - 5);
    }

    const spec = analysis.avgSpectrum;
    const df = analysis.sampleRate / FFT_SIZE;
    let maxMag = 1e-6;
    const maxBin = Math.min(spec.length - 1, Math.ceil(maxFreq / df));
    const minBin = Math.max(1, Math.floor(80 / df));
    for (let k = minBin; k <= maxBin; k++) {
      if (spec[k] > maxMag) maxMag = spec[k];
    }

    // Spectrum Curve + Fill
    ctx.beginPath();
    ctx.moveTo(0, h - 20);
    for (let px = 0; px < w; px++) {
      const freq = (px / w) * maxFreq;
      const bin = Math.min(maxBin, Math.max(minBin, Math.round(freq / df)));
      const norm = spec[bin] / maxMag;
      const y = h - 20 - norm * (h - 32);
      ctx.lineTo(px, y);
    }
    ctx.lineTo(w, h - 20);
    ctx.closePath();
    ctx.fillStyle = 'rgba(232, 122, 56, 0.25)';
    ctx.fill();

    ctx.strokeStyle = '#e87a38';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Split line at 1200 Hz
    ctx.strokeStyle = '#6e7f96';
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(splitX, 0); ctx.lineTo(splitX, h - 20); ctx.stroke();
    ctx.setLineDash([]);

    // Spectral Centroid Marker
    const cx = Math.min(w - 2, Math.max(2, (analysis.metrics.spectralCentroidHz / maxFreq) * w));
    ctx.strokeStyle = '#fcf697';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(cx, 6); ctx.lineTo(cx, h - 20); ctx.stroke();
    ctx.fillStyle = '#fcf697';
    ctx.font = 'bold 11px monospace';
    const label = `fc: ${analysis.metrics.spectralCentroidHz} Hz`;
    ctx.fillText(label, Math.min(w - 108, cx + 6), 18);
  }

  global.BrickAcoustic = {
    generateSyntheticImpact,
    playAudioBuffer,
    extractSingleTap,
    computeAcousticAnalysis,
    captureLiveMicTap,
    renderWaveformCanvas,
    renderSpectrumCanvas
  };
})(window);
