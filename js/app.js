(function () {
  'use strict';

  const STORAGE_KEY = 'masonry_ndt_batch_ledger_v1';

  const state = {
    refImg: null,
    refSourceLabel: 'Class 1 Synthetic Std',
    rawTestImg: null,
    visualSourceLabel: 'Synthetic: Class 1 Pristine',
    viewMode: 'boxes',
    visionResult: null,

    taps: [],
    acousticMode: 'synthetic', // 'synthetic' | 'mic'
    acousticProfileLabel: 'Synthetic: Crisp Ring',
    use3TapAvg: true,
    acousticResult: null,

    visualWeightPct: 50,
    enableOverrides: true,
    fusionResult: null,

    webcamStream: null,
    ledger: [],
    nextSampleNum: 1
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function setSeverityPillClass(pillEl, score) {
    pillEl.classList.remove('sev-ok', 'sev-warn', 'sev-danger');
    if (score > 62) pillEl.classList.add('sev-danger');
    else if (score > 30) pillEl.classList.add('sev-warn');
    else pillEl.classList.add('sev-ok');
  }

  function setMetricTileLevel(tileEl, level) {
    tileEl.classList.remove('tile-ok', 'tile-warn', 'tile-danger');
    if (level === 'danger') tileEl.classList.add('tile-danger');
    else if (level === 'warn') tileEl.classList.add('tile-warn');
    else tileEl.classList.add('tile-ok');
  }

  function classifyEfflorescencePct(pct) {
    const val = Math.max(0, Math.min(100, Number(pct) || 0));
    if (val === 0) return { label: 'Nil (0%)', cls: 'c1' };
    if (val < 10) return { label: 'Slight (<10%)', cls: 'c1' };
    if (val <= 50) return { label: 'Moderate (10\u201350%)', cls: 'c2' };
    return { label: 'Heavy (>50%)', cls: 'rej' };
  }

  function updateEfflorescenceCalculator(pct, isAutoSync) {
    const clamped = Math.max(0, Math.min(100, Math.round((Number(pct) || 0) * 10) / 10));
    $('eff-calc-pct').value = clamped.toFixed(1);
    const grade = classifyEfflorescencePct(clamped);
    const badge = $('eff-calc-badge');
    badge.className = `tbl-badge ${grade.cls}`;
    badge.textContent = grade.label;
    $('eff-sync-status').textContent = isAutoSync
      ? 'Auto-synced from Salt Mask'
      : 'Manual override (click Sync CV to restore)';
  }

  function setActiveVisionView(viewMode) {
    state.viewMode = viewMode;
    document.querySelectorAll('.seg-tab').forEach((t) => {
      const active = t.dataset.view === viewMode;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }

  // =========================================================================
  // MODULE 01: COMPUTER VISION FLOW
  // =========================================================================
  function runVisionPipeline() {
    state.visionResult = window.BrickVision.analyzeBrickVision(state.rawTestImg, state.refImg);
    renderVisionUI();
    runFusionPipeline();
  }

  function renderVisionUI() {
    const res = state.visionResult;
    if (!res) return;

    const mainCanvas = $('cv-main-canvas');
    window.BrickVision.renderVisionView(mainCanvas, res, state.viewMode);
    window.BrickVision.renderImageDataToCanvas($('cv-ref-canvas'), state.refImg);
    window.BrickVision.renderImageDataToCanvas($('modal-ref-preview'), state.refImg);

    $('heatmap-legend').classList.toggle('hidden', state.viewMode !== 'heatmap');
    $('ref-pip-box').classList.toggle('hidden', !$('chk-show-ref').checked);

    const m = res.metrics;
    $('cv-severity-val').textContent = m.visualSeverity.toFixed(1);
    setSeverityPillClass($('cv-score-pill'), m.visualSeverity);

    $('cv-box-count').textContent = String(m.boxCount);
    $('cv-area-pct').textContent = `${m.anomalousPct.toFixed(1)}%`;
    $('cv-edge-delta').textContent = m.meanEdgeDelta.toFixed(1);
    const sign = m.lightingDeltaMean >= 0 ? '+' : '';
    $('cv-light-delta').textContent = `${sign}${m.lightingDeltaMean.toFixed(1)}`;
    $('cv-source-tag').textContent = `Source: ${state.visualSourceLabel}`;
    $('baseline-source-label').textContent = state.refSourceLabel;

    // IS 3495 / ASTM C67 Warpage, Efflorescence & CIE L*a*b* Firing Uniformity
    const w = res.warpage;
    $('cv-warpage-val').textContent = `${w.maxBowMm.toFixed(2)} mm \u2022 ${w.status}`;
    setMetricTileLevel($('tile-warpage'), w.level);

    const eff = res.efflorescence;
    $('cv-salt-val').textContent = `${eff.coveragePct.toFixed(1)}% \u2022 ${eff.classification}`;
    setMetricTileLevel($('tile-salt'), eff.level);
    updateEfflorescenceCalculator(eff.coveragePct, true);

    const fir = res.firing;
    $('cv-firing-val').textContent = `${fir.uniformityPct.toFixed(1)}% \u2022 ${fir.diagnosis}`;
    setMetricTileLevel($('tile-firing'), fir.level);

    const listEl = $('cv-bbox-list');
    if (res.boxes.length === 0) {
      listEl.innerHTML = '<div class="empty-inline">No structural anomalies exceeding threshold.</div>';
    } else {
      listEl.innerHTML = res.boxes
        .map((b) => {
          const cls = b.severity >= 60 ? 'high' : 'med';
          return `<span class="bbox-pill ${cls}">#${b.id} ${escapeHtml(b.type)} &bull; ${b.w}&times;${b.h}px (${b.area}px&sup2;) &bull; Sev ${b.severity}</span>`;
        })
        .join('');
    }
  }

  function selectSyntheticBrick(presetKey, labelText) {
    $('cv-synthetic-select').value = presetKey;
    state.rawTestImg = window.BrickVision.generateSyntheticBrick(presetKey);
    state.visualSourceLabel = `Synthetic: ${labelText || $('cv-synthetic-select').selectedOptions[0].textContent}`;
    runVisionPipeline();
  }

  function handleImageUpload(file, asBaseline) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const imgData = window.BrickVision.captureSourceToImageData(img);
      URL.revokeObjectURL(url);
      if (asBaseline) {
        state.refImg = imgData;
        state.refSourceLabel = `Upload: ${file.name.slice(0, 20)}`;
      } else {
        state.rawTestImg = imgData;
        state.visualSourceLabel = `Upload: ${file.name.slice(0, 22)}`;
      }
      runVisionPipeline();
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      alert('Unable to decode selected image file.');
    };
    img.src = url;
  }

  async function openWebcam() {
    const panel = $('webcam-panel');
    const video = $('webcam-video');
    const status = $('webcam-status');
    panel.classList.remove('hidden');

    if (state.webcamStream) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      status.textContent = 'Webcam API unavailable in this browser context.';
      return;
    }

    try {
      state.webcamStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 400 } },
        audio: false
      });
      video.srcObject = state.webcamStream;
      status.textContent = 'Camera active. Align brick within frame and click Capture.';
    } catch (err) {
      status.textContent = `Camera error: ${err.message}`;
    }
  }

  function closeWebcam() {
    $('webcam-panel').classList.add('hidden');
    if (state.webcamStream) {
      state.webcamStream.getTracks().forEach((t) => t.stop());
      state.webcamStream = null;
    }
    $('webcam-video').srcObject = null;
  }

  function captureWebcam(asBaseline) {
    const video = $('webcam-video');
    if (!video.videoWidth) {
      $('webcam-status').textContent = 'Camera stream not ready yet.';
      return;
    }
    const imgData = window.BrickVision.captureSourceToImageData(video);
    if (asBaseline) {
      state.refImg = imgData;
      state.refSourceLabel = 'Webcam Class 1 Ref';
    } else {
      state.rawTestImg = imgData;
      state.visualSourceLabel = 'Webcam Capture';
    }
    runVisionPipeline();
  }

  // =========================================================================
  // MODULE 02: ACOUSTIC DSP FLOW
  // =========================================================================
  function runAcousticPipeline() {
    state.acousticResult = window.BrickAcoustic.computeAcousticAnalysis(state.taps, state.use3TapAvg);
    renderAcousticUI();
    runFusionPipeline();
  }

  function renderAcousticUI() {
    const res = state.acousticResult;
    if (!res) return;

    window.BrickAcoustic.renderWaveformCanvas($('ac-wave-canvas'), res);
    window.BrickAcoustic.renderSpectrumCanvas($('ac-fft-canvas'), res);

    const m = res.metrics;
    $('ac-severity-val').textContent = m.acousticSeverity.toFixed(1);
    setSeverityPillClass($('ac-score-pill'), m.acousticSeverity);

    $('ac-centroid').textContent = `${m.spectralCentroidHz} Hz`;
    $('ac-decay').textContent = `${m.decayMs} ms`;
    $('ac-hilo').textContent = m.hiLoRatio.toFixed(2);
    $('ac-snr').textContent = `${m.snrDb.toFixed(1)} dB (${m.snrValid ? 'PASS' : 'LOW SNR'})`;

    const snrTile = $('ac-snr-tile');
    snrTile.classList.remove('tile-ok', 'tile-warn');
    snrTile.classList.add(m.snrValid ? 'tile-ok' : 'tile-warn');

    const avgTag = res.tapCountUsed > 1 ? ` [${res.tapCountUsed}-Tap Avg]` : '';
    $('ac-profile-tag').textContent = `${state.acousticProfileLabel}${avgTag}`;

    // Update 3-tap slot pills
    const slotEls = document.querySelectorAll('#tap-slots .tap-slot');
    slotEls.forEach((el, idx) => {
      const tap = state.taps[idx];
      if (tap) {
        el.classList.add('filled');
        // Compute quick single-tap centroid preview
        const single = window.BrickAcoustic.computeAcousticAnalysis([tap], false);
        el.textContent = `Tap ${idx + 1}: ${single.metrics.spectralCentroidHz} Hz`;
      } else {
        el.classList.remove('filled');
        el.textContent = `Tap ${idx + 1}: \u2014`;
      }
    });
  }

  function triggerSyntheticAcoustic(profile, playSound) {
    document.querySelectorAll('[data-acoustic]').forEach((btn) => {
      btn.classList.toggle('active-profile', btn.dataset.acoustic === profile);
    });

    const { samples, sampleRate } = window.BrickAcoustic.generateSyntheticImpact(profile);
    if (playSound) {
      window.BrickAcoustic.playAudioBuffer(samples, sampleRate);
    }

    const tap = window.BrickAcoustic.extractSingleTap(samples, sampleRate);
    state.taps = [tap];
    state.acousticMode = 'synthetic';
    const names = { crisp: 'Crisp Ring', damped: 'Damped Ring', thud: 'Dull Thud' };
    state.acousticProfileLabel = `Profile: ${names[profile] || profile}`;
    runAcousticPipeline();
  }

  async function handleLiveMicCapture() {
    const btn = $('btn-mic-capture');
    const progWrap = $('mic-progress-wrap');
    const progBar = $('mic-progress-bar');
    const progText = $('mic-progress-text');

    btn.disabled = true;
    progWrap.classList.remove('hidden');
    progBar.style.width = '0%';
    progText.textContent = 'Listening... Strike brick firmly now (2.0s)';

    try {
      const { samples, sampleRate } = await window.BrickAcoustic.captureLiveMicTap((pct) => {
        progBar.style.width = `${Math.round(pct * 100)}%`;
      });
      const tap = window.BrickAcoustic.extractSingleTap(samples, sampleRate);

      if (state.acousticMode !== 'mic') {
        state.taps = [];
        state.acousticMode = 'mic';
      }
      if (state.taps.length >= 3) {
        state.taps.shift();
      }
      state.taps.push(tap);
      state.acousticProfileLabel = 'Live Microphone';
      document.querySelectorAll('[data-acoustic]').forEach((b) => b.classList.remove('active-profile'));
      runAcousticPipeline();
    } catch (err) {
      alert(`Microphone capture failed: ${err.message}`);
    } finally {
      btn.disabled = false;
      progWrap.classList.add('hidden');
    }
  }

  // =========================================================================
  // MODULE 03: COMBINED FUSION ENGINE
  // =========================================================================
  function runFusionPipeline() {
    if (!state.visionResult || !state.acousticResult) return;

    state.fusionResult = window.BrickFusion.evaluateUnit(state.visionResult, state.acousticResult, {
      visualWeightPct: state.visualWeightPct,
      enableOverrides: state.enableOverrides
    });

    renderFusionUI();
  }

  function renderFusionUI() {
    const f = state.fusionResult;
    if (!f) return;

    $('lbl-weight-vis').textContent = `${f.visualWeightPct}%`;
    $('lbl-weight-aco').textContent = `${f.acousticWeightPct}%`;

    const badge = $('fusion-class-badge');
    badge.className = `classification-badge ${f.classCode}`;
    const statusText = f.classification === 'Reject' ? 'REJECT \u2022 FAIL' : `${f.classification.toUpperCase()} \u2022 PASS`;
    badge.textContent = statusText;

    $('fusion-combined-score').textContent = f.combinedSeverity.toFixed(1);
    $('fusion-bar-fill').style.width = `${f.combinedSeverity}%`;
    $('fusion-bar-marker').style.left = `${f.combinedSeverity}%`;

    $('std-is1077').innerHTML = `<strong>IS 1077:</strong> ${escapeHtml(f.is1077Note)}`;
    $('std-astm').innerHTML = `<strong>ASTM C67:</strong> ${escapeHtml(f.astmC67Note)}`;

    const ovEl = $('fusion-override-trace');
    if (f.overrideTriggered) {
      ovEl.classList.add('triggered');
      ovEl.textContent = `OVERRIDE ACTIVE: ${f.overrideReasons.join(' | ')}`;
    } else {
      ovEl.classList.remove('triggered');
      ovEl.textContent = `Weighted fusion (${f.weightedScore.toFixed(1)}) \u2014 No critical-flaw override triggered.`;
    }

    const diagBanner = $('fusion-diagnostic-banner');
    diagBanner.className = `diagnostic-banner diag-${f.diagnosisLevel}`;
    $('fusion-diag-title').textContent = `Root-Cause Analysis: ${f.diagnosisTitle}`;
    $('fusion-diag-desc').textContent = f.diagnosisDesc;
  }

  // =========================================================================
  // BATCH LEDGER & CSV EXPORT
  // =========================================================================
  function loadLedgerFromStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          state.ledger = parsed;
          state.nextSampleNum = parsed.length + 1;
        }
      }
    } catch (_e) {
      state.ledger = [];
    }
    syncNextBrickIdInput();
    renderLedger();
  }

  function saveLedger() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.ledger));
    } catch (_e) {
      // Ignore quota issues
    }
  }

  function syncNextBrickIdInput() {
    $('input-brick-id').value = `BRK-${String(state.nextSampleNum).padStart(3, '0')}`;
  }

  function logCurrentUnit() {
    if (!state.visionResult || !state.acousticResult || !state.fusionResult) return;

    const brickId = ($('input-brick-id').value || '').trim() || `BRK-${String(state.nextSampleNum).padStart(3, '0')}`;
    const batchLot = ($('input-batch-lot').value || '').trim() || 'LOT-2026-A';

    const vm = state.visionResult.metrics;
    const w = state.visionResult.warpage;
    const eff = state.visionResult.efflorescence;
    const fir = state.visionResult.firing;
    const am = state.acousticResult.metrics;
    const fm = state.fusionResult;

    state.ledger.unshift({
      uid: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      brickId,
      batchLot,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
      visualSource: state.visualSourceLabel,
      acousticSource: state.acousticProfileLabel,
      lightingDeltaMean: vm.lightingDeltaMean,
      boxCount: vm.boxCount,
      visualSeverity: vm.visualSeverity,
      maxBowMm: w.maxBowMm,
      warpageStatus: w.status,
      efflorescencePct: eff.coveragePct,
      efflorescenceClass: eff.classification,
      firingUniformityPct: fir.uniformityPct,
      kilnDiagnosis: fir.diagnosis,
      spectralCentroidHz: am.spectralCentroidHz,
      decayMs: am.decayMs,
      hiLoRatio: am.hiLoRatio,
      snrDb: am.snrDb,
      snrValid: am.snrValid,
      acousticSeverity: am.acousticSeverity,
      visualWeightPct: fm.visualWeightPct,
      acousticWeightPct: fm.acousticWeightPct,
      combinedSeverity: fm.combinedSeverity,
      overrideTriggered: fm.overrideTriggered,
      overrideReasons: fm.overrideReasons,
      classification: fm.classification,
      diagnosisKey: fm.diagnosisKey,
      diagnosisTitle: fm.diagnosisTitle
    });

    state.nextSampleNum++;
    syncNextBrickIdInput();
    saveLedger();
    renderLedger();
  }

  function seedDemoBatch() {
    const demoSpecs = [
      { id: 'BRK-101', vis: 'pristine', vLabel: 'Synthetic: Class 1 Pristine', aco: 'crisp', aLabel: 'Profile: Crisp Ring' },
      { id: 'BRK-102', vis: 'lighting', vLabel: 'Synthetic: Uneven Lighting', aco: 'crisp', aLabel: 'Profile: Crisp Ring' },
      { id: 'BRK-103', vis: 'hairline', vLabel: 'Synthetic: Hairline Surface Crack', aco: 'damped', aLabel: 'Profile: Damped Ring' },
      { id: 'BRK-104', vis: 'hidden_candidate', vLabel: 'Synthetic: Surface Clean', aco: 'thud', aLabel: 'Profile: Dull Thud' },
      { id: 'BRK-105', vis: 'spall', vLabel: 'Synthetic: Corner Spall & Chip', aco: 'damped', aLabel: 'Profile: Damped Ring' },
      { id: 'BRK-106', vis: 'warped_efflorescence', vLabel: 'Synthetic: Sim Warped + Efflorescence', aco: 'damped', aLabel: 'Profile: Damped Ring' }
    ];

    const ref = state.refImg || window.BrickVision.generateSyntheticBrick('baseline');
    demoSpecs.forEach((spec) => {
      const testImg = window.BrickVision.generateSyntheticBrick(spec.vis);
      const vRes = window.BrickVision.analyzeBrickVision(testImg, ref);
      const { samples, sampleRate } = window.BrickAcoustic.generateSyntheticImpact(spec.aco);
      const tap = window.BrickAcoustic.extractSingleTap(samples, sampleRate);
      const aRes = window.BrickAcoustic.computeAcousticAnalysis([tap], false);
      const fRes = window.BrickFusion.evaluateUnit(vRes, aRes, {
        visualWeightPct: state.visualWeightPct,
        enableOverrides: state.enableOverrides
      });

      state.ledger.unshift({
        uid: `${Date.now()}-${spec.id}-${Math.random().toString(36).slice(2, 6)}`,
        brickId: spec.id,
        batchLot: 'LOT-DEMO-01',
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        visualSource: spec.vLabel,
        acousticSource: spec.aLabel,
        lightingDeltaMean: vRes.metrics.lightingDeltaMean,
        boxCount: vRes.metrics.boxCount,
        visualSeverity: vRes.metrics.visualSeverity,
        maxBowMm: vRes.warpage.maxBowMm,
        warpageStatus: vRes.warpage.status,
        efflorescencePct: vRes.efflorescence.coveragePct,
        efflorescenceClass: vRes.efflorescence.classification,
        firingUniformityPct: vRes.firing.uniformityPct,
        kilnDiagnosis: vRes.firing.diagnosis,
        spectralCentroidHz: aRes.metrics.spectralCentroidHz,
        decayMs: aRes.metrics.decayMs,
        hiLoRatio: aRes.metrics.hiLoRatio,
        snrDb: aRes.metrics.snrDb,
        snrValid: aRes.metrics.snrValid,
        acousticSeverity: aRes.metrics.acousticSeverity,
        visualWeightPct: fRes.visualWeightPct,
        acousticWeightPct: fRes.acousticWeightPct,
        combinedSeverity: fRes.combinedSeverity,
        overrideTriggered: fRes.overrideTriggered,
        overrideReasons: fRes.overrideReasons,
        classification: fRes.classification,
        diagnosisKey: fRes.diagnosisKey,
        diagnosisTitle: fRes.diagnosisTitle
      });
    });

    saveLedger();
    renderLedger();
  }

  function renderLedger() {
    const records = state.ledger;
    const total = records.length;
    const c1 = records.filter((r) => r.classification === 'Class 1').length;
    const c2 = records.filter((r) => r.classification === 'Class 2').length;
    const rej = records.filter((r) => r.classification === 'Reject').length;
    const hidden = records.filter((r) => r.diagnosisKey === 'hidden_internal_crack').length;
    const passRate = total ? (((c1 + c2) / total) * 100).toFixed(1) : '0.0';
    const avgSev = total ? (records.reduce((s, r) => s + r.combinedSeverity, 0) / total).toFixed(1) : '0.0';

    $('kpi-total').textContent = String(total);
    $('kpi-pass-rate').textContent = `${passRate}%`;
    $('kpi-class-split').textContent = `C1: ${c1} \u2022 C2: ${c2} \u2022 Reject: ${rej}`;
    $('kpi-avg-severity').textContent = avgSev;
    $('kpi-hidden-cracks').textContent = String(hidden);

    const tbody = $('ledger-tbody');
    if (total === 0) {
      tbody.innerHTML =
        '<tr class="empty-row"><td colspan="10">No bricks logged yet. Inspect a unit above and click &ldquo;Log Unit to Batch Ledger&rdquo; or load the demo batch.</td></tr>';
      return;
    }

    tbody.innerHTML = records
      .map((r) => {
        const bCls = r.classification === 'Class 1' ? 'c1' : r.classification === 'Class 2' ? 'c2' : 'rej';
        const bowTxt = r.maxBowMm !== undefined ? `${Number(r.maxBowMm).toFixed(1)}mm` : '0.0mm';
        const saltTxt = r.efflorescencePct !== undefined ? `${Number(r.efflorescencePct).toFixed(0)}%` : '0%';
        return `
          <tr>
            <td><strong>${escapeHtml(r.brickId)}</strong></td>
            <td>${escapeHtml(r.batchLot)}</td>
            <td class="mono-dim">${escapeHtml(r.timestamp)}</td>
            <td>${escapeHtml(r.visualSource)}<br><span class="mono-dim">${escapeHtml(r.acousticSource)} &bull; Bow ${bowTxt} &bull; Salt ${saltTxt}</span></td>
            <td class="mono-dim">${r.visualSeverity.toFixed(1)}</td>
            <td class="mono-dim">${r.acousticSeverity.toFixed(1)}</td>
            <td><strong>${r.combinedSeverity.toFixed(1)}</strong></td>
            <td><span class="tbl-badge ${bCls}">${escapeHtml(r.classification)}</span></td>
            <td>${escapeHtml(r.diagnosisTitle)}</td>
            <td><button class="btn btn-ghost btn-sm" data-del-uid="${escapeHtml(r.uid)}" type="button">Remove</button></td>
          </tr>
        `;
      })
      .join('');
  }

  function exportLedgerCSV() {
    if (state.ledger.length === 0) {
      alert('Log at least one inspected brick before exporting a CSV audit report.');
      return;
    }
    const csv = window.BrickFusion.generateAuditCSV(state.ledger);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().replace(/[:T-]/g, '').slice(0, 14);
    a.href = url;
    a.download = `brick_qc_audit_${stamp}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // =========================================================================
  // FULL SCENARIO PRESETS & EVENT BINDINGS
  // =========================================================================
  function runQuickScenario(key) {
    const map = {
      class1: { vis: 'pristine', vLabel: 'Class 1 Pristine', aco: 'crisp', view: 'boxes' },
      lighting: { vis: 'lighting', vLabel: 'Uneven Lighting (Good Brick)', aco: 'crisp', view: 'boxes' },
      surface_crack: { vis: 'hairline', vLabel: 'Hairline Surface Crack', aco: 'damped', view: 'boxes' },
      hidden_crack: { vis: 'hidden_candidate', vLabel: 'Surface Clean (Internal Test)', aco: 'thud', view: 'boxes' },
      spall_reject: { vis: 'spall', vLabel: 'Corner Spall & Chip', aco: 'damped', view: 'boxes' },
      warped_efflorescence: { vis: 'warped_efflorescence', vLabel: 'Sim Warped + Efflorescence', aco: 'damped', view: 'warpage' }
    };
    const cfg = map[key];
    if (!cfg) return;
    if (cfg.view) setActiveVisionView(cfg.view);
    selectSyntheticBrick(cfg.vis, cfg.vLabel);
    triggerSyntheticAcoustic(cfg.aco, true);
  }

  function init() {
    // Initialize Reference Baseline & Initial Test Unit
    state.refImg = window.BrickVision.generateSyntheticBrick('baseline');
    state.rawTestImg = window.BrickVision.generateSyntheticBrick('pristine');
    state.visionResult = window.BrickVision.analyzeBrickVision(state.rawTestImg, state.refImg);

    const { samples, sampleRate } = window.BrickAcoustic.generateSyntheticImpact('crisp');
    state.taps = [window.BrickAcoustic.extractSingleTap(samples, sampleRate)];
    state.acousticResult = window.BrickAcoustic.computeAcousticAnalysis(state.taps, true);

    renderVisionUI();
    renderAcousticUI();
    runFusionPipeline();
    loadLedgerFromStorage();

    // Quick Scenario Chips
    document.querySelectorAll('[data-scenario]').forEach((btn) => {
      btn.addEventListener('click', () => runQuickScenario(btn.dataset.scenario));
    });

    // Module 01 Events
    $('cv-synthetic-select').addEventListener('change', (e) => {
      selectSyntheticBrick(e.target.value);
    });

    $('cv-file-input').addEventListener('change', (e) => {
      handleImageUpload(e.target.files[0], false);
      e.target.value = '';
    });

    document.querySelectorAll('.seg-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        setActiveVisionView(tab.dataset.view);
        renderVisionUI();
      });
    });

    $('eff-calc-pct').addEventListener('input', (e) => {
      updateEfflorescenceCalculator(e.target.value, false);
    });
    $('btn-eff-sync').addEventListener('click', () => {
      if (state.visionResult && state.visionResult.efflorescence) {
        updateEfflorescenceCalculator(state.visionResult.efflorescence.coveragePct, true);
      }
    });

    $('chk-show-ref').addEventListener('change', () => {
      $('ref-pip-box').classList.toggle('hidden', !$('chk-show-ref').checked);
    });

    // Webcam Controls
    $('btn-webcam-toggle').addEventListener('click', openWebcam);
    $('btn-webcam-close').addEventListener('click', closeWebcam);
    $('btn-webcam-snap-test').addEventListener('click', () => captureWebcam(false));
    $('btn-webcam-snap-ref').addEventListener('click', () => captureWebcam(true));

    // Baseline Modal Controls
    $('btn-open-baseline').addEventListener('click', () => {
      window.BrickVision.renderImageDataToCanvas($('modal-ref-preview'), state.refImg);
      $('baseline-modal').classList.remove('hidden');
    });
    $('btn-close-baseline').addEventListener('click', () => $('baseline-modal').classList.add('hidden'));
    $('baseline-modal').addEventListener('click', (e) => {
      if (e.target.id === 'baseline-modal') $('baseline-modal').classList.add('hidden');
    });
    $('ref-file-input').addEventListener('change', (e) => {
      handleImageUpload(e.target.files[0], true);
      e.target.value = '';
    });
    $('btn-ref-from-webcam').addEventListener('click', () => {
      $('baseline-modal').classList.add('hidden');
      openWebcam();
    });
    $('btn-ref-reset').addEventListener('click', () => {
      state.refImg = window.BrickVision.generateSyntheticBrick('baseline');
      state.refSourceLabel = 'Class 1 Synthetic Std';
      runVisionPipeline();
    });

    // Module 02 Events
    document.querySelectorAll('[data-acoustic]').forEach((btn) => {
      btn.addEventListener('click', () => triggerSyntheticAcoustic(btn.dataset.acoustic, true));
    });

    $('btn-mic-capture').addEventListener('click', handleLiveMicCapture);
    $('btn-mic-clear').addEventListener('click', () => {
      triggerSyntheticAcoustic('crisp', false);
    });

    $('chk-3tap-avg').addEventListener('change', (e) => {
      state.use3TapAvg = e.target.checked;
      runAcousticPipeline();
    });

    // Module 03 Events
    $('slider-fusion-weight').addEventListener('input', (e) => {
      state.visualWeightPct = Number(e.target.value);
      runFusionPipeline();
    });
    $('chk-critical-override').addEventListener('change', (e) => {
      state.enableOverrides = e.target.checked;
      runFusionPipeline();
    });
    $('btn-log-brick').addEventListener('click', logCurrentUnit);

    // Ledger Events
    $('btn-seed-batch').addEventListener('click', seedDemoBatch);
    $('btn-clear-ledger').addEventListener('click', () => {
      state.ledger = [];
      saveLedger();
      renderLedger();
    });
    $('btn-export-csv').addEventListener('click', exportLedgerCSV);

    $('ledger-tbody').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-del-uid]');
      if (!btn) return;
      const uid = btn.getAttribute('data-del-uid');
      state.ledger = state.ledger.filter((r) => r.uid !== uid);
      saveLedger();
      renderLedger();
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
