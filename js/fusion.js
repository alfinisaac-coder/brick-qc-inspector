(function (global) {
  'use strict';

  /**
   * Fuses Module 01 (Visual) and Module 02 (Acoustic) scores using adjustable
   * weighting, IS 1077 / ASTM C67 critical-flaw overrides, and root-cause diagnostics.
   */
  function evaluateUnit(visionResult, acousticResult, options) {
    const visualWeightPct = options.visualWeightPct ?? 50;
    const enableOverrides = options.enableOverrides !== false;

    const vis = visionResult.metrics.visualSeverity;
    const aco = acousticResult.metrics.acousticSeverity;
    const warp = visionResult.warpage || { maxBowMm: 0, status: 'Pass' };
    const eff = visionResult.efflorescence || { coveragePct: 0, classification: 'Nil' };
    const firing = visionResult.firing || { uniformityPct: 100, diagnosis: 'Uniformly Fired' };

    const wv = visualWeightPct / 100;
    const wa = 1 - wv;

    const weightedScore = vis * wv + aco * wa;
    let finalScore = weightedScore;
    const overrideReasons = [];

    if (enableOverrides) {
      if (vis >= 72 || visionResult.metrics.maxBoxAreaRatio >= 0.06) {
        overrideReasons.push('Critical Visual Structural Flaw (IS 1077 / ASTM C67 crack/spall limit exceeded)');
        finalScore = Math.max(finalScore, 76);
      }
      if (aco >= 75) {
        overrideReasons.push('Critical Acoustic Damping (Dull thud / loss of vitrified resonance)');
        finalScore = Math.max(finalScore, 76);
      }
      if (warp.maxBowMm > 3.5) {
        overrideReasons.push(`Excessive Warpage ${warp.maxBowMm.toFixed(2)} mm > 3.5 mm (IS 3495 / ASTM C67 Reject)`);
        finalScore = Math.max(finalScore, 74);
      } else if (warp.maxBowMm > 2.0 && finalScore < 35) {
        overrideReasons.push(`Warpage Warning ${warp.maxBowMm.toFixed(2)} mm (2.1\u20133.5 mm)`);
        finalScore = Math.max(finalScore, 35);
      }
      if (eff.coveragePct > 50) {
        overrideReasons.push(`Heavy Efflorescence ${eff.coveragePct.toFixed(1)}% > 50% (IS 3495 Part 3 Reject)`);
        finalScore = Math.max(finalScore, 72);
      } else if (eff.coveragePct >= 10 && finalScore < 36) {
        overrideReasons.push(`Moderate Efflorescence ${eff.coveragePct.toFixed(1)}% (IS 3495 Part 3 Class 2)`);
        finalScore = Math.max(finalScore, 36);
      }
      const hasSevereCrack = visionResult.boxes.some((b) => b.type === 'Crack' && b.severity >= 62);
      if (hasSevereCrack && finalScore < 65) {
        overrideReasons.push('Active Structural Crack Propagation Override');
        finalScore = Math.max(finalScore, 65);
      }
    }

    finalScore = Math.round(Math.min(100, Math.max(0, finalScore)) * 10) / 10;

    // Classification (Class 1 / Class 2 / Reject)
    let classification = 'Class 1';
    let classCode = 'class-1';
    let is1077Note = 'Meets IS 1077 Class 1 soundness, sharp edges, and clear metallic ringing tone.';
    let astmC67Note = 'Passes ASTM C67 Grade SW/MW structural integrity and surface crack limits.';

    if (finalScore > 62) {
      classification = 'Reject';
      classCode = 'class-reject';
      is1077Note = 'FAILS IS 1077: Structural cracking, spalling, or dull ringing sound on impact.';
      astmC67Note = 'FAILS ASTM C67: Exceeds allowable fracture/chippage or matrix integrity threshold.';
    } else if (finalScore > 30) {
      classification = 'Class 2';
      classCode = 'class-2';
      is1077Note = 'IS 1077 Class 2: Minor surface blemishes or slightly damped resonance; non-facing use.';
      astmC67Note = 'ASTM C67 Conditional: Moderate visual/acoustic variance; verify lot sample.';
    }

    // Root-Cause Detection (including Hidden Internal Crack divergence)
    let diagnosisKey = 'sound';
    let diagnosisTitle = 'Sound Structural Unit';
    let diagnosisDesc = 'Visual surface conforms to Class 1 reference baseline and acoustic ring-down confirms homogeneous vitrification.';
    let diagnosisLevel = 'ok';

    if (vis < 28 && aco >= 55) {
      diagnosisKey = 'hidden_internal_crack';
      diagnosisTitle = 'Hidden Internal Crack / Subsurface Delamination Detected';
      diagnosisDesc =
        `Visual face appears intact (Vis ${vis}), yet acoustic DSP detects severe damping (Aco ${aco}, fc=${acousticResult.metrics.spectralCentroidHz} Hz, decay=${acousticResult.metrics.decayMs} ms). Recommended: destructive core split check.`;
      diagnosisLevel = 'hidden';
    } else if (warp.maxBowMm > 3.5 || eff.coveragePct >= 10) {
      diagnosisKey = 'warpage_efflorescence';
      diagnosisTitle =
        warp.maxBowMm > 3.5 && eff.coveragePct >= 10
          ? `Geometric Warpage (${warp.maxBowMm.toFixed(2)} mm) + ${eff.classification} Efflorescence (${eff.coveragePct.toFixed(1)}%)`
          : warp.maxBowMm > 3.5
          ? `Excessive Kiln Warpage (${warp.maxBowMm.toFixed(2)} mm)`
          : `${eff.classification} Soluble Salt Efflorescence (${eff.coveragePct.toFixed(1)}%)`;
      diagnosisDesc =
        `IS 3495 flatness bow: ${warp.maxBowMm.toFixed(2)} mm (${warp.status}); IS 3495 Pt.3 salt coverage: ${eff.coveragePct.toFixed(1)}% (${eff.classification}); Kiln firing: ${firing.diagnosis} (${firing.uniformityPct.toFixed(1)}%).`;
      diagnosisLevel = warp.maxBowMm > 3.5 || eff.coveragePct > 50 ? 'hidden' : 'warn';
    } else if (vis >= 50 && aco < 32) {
      diagnosisKey = 'surface_damage';
      diagnosisTitle = 'Localized Surface Crack / Edge Spall (Core Intact)';
      diagnosisDesc =
        `Surface anomalies flagged (Vis ${vis}, ${visionResult.metrics.boxCount} flaw boxes) while acoustic core remains resonant (Aco ${aco}). Likely mechanical handling chip or shallow firing crack.`;
      diagnosisLevel = 'warn';
    } else if (vis >= 50 && aco >= 55) {
      diagnosisKey = 'compound_failure';
      diagnosisTitle = 'Compound Through-Body Structural Failure';
      diagnosisDesc =
        `Both surface geometry (Vis ${vis}) and internal acoustic resonance (Aco ${aco}) indicate deep structural fracture.`;
      diagnosisLevel = 'hidden';
    } else if (finalScore > 30) {
      diagnosisKey = 'moderate_variance';
      diagnosisTitle = 'Moderate Kiln Firing / Surface Matrix Variance';
      diagnosisDesc =
        'Unit exhibits minor edge wear or slightly damped clay vitrification consistent with Class 2 masonry.';
      diagnosisLevel = 'warn';
    }

    return {
      visualSeverity: vis,
      acousticSeverity: aco,
      weightedScore: Math.round(weightedScore * 10) / 10,
      combinedSeverity: finalScore,
      visualWeightPct,
      acousticWeightPct: 100 - visualWeightPct,
      overrideTriggered: overrideReasons.length > 0,
      overrideReasons,
      classification,
      classCode,
      is1077Note,
      astmC67Note,
      diagnosisKey,
      diagnosisTitle,
      diagnosisDesc,
      diagnosisLevel
    };
  }

  function csvEscape(val) {
    const str = String(val ?? '');
    if (/[",\r\n]/.test(str)) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  /**
   * Formats the Batch Ledger into an RFC-4180 CSV Audit Report with summary KPIs.
   */
  function generateAuditCSV(records) {
    const total = records.length;
    const c1 = records.filter((r) => r.classification === 'Class 1').length;
    const c2 = records.filter((r) => r.classification === 'Class 2').length;
    const rej = records.filter((r) => r.classification === 'Reject').length;
    const passRate = total ? (((c1 + c2) / total) * 100).toFixed(1) : '0.0';
    const avgSev = total ? (records.reduce((s, r) => s + r.combinedSeverity, 0) / total).toFixed(1) : '0.0';

    const lines = [
      ['MASONRY NDT AUDIT REPORT (IS 1077 / ASTM C67)'].map(csvEscape).join(','),
      ['Generated At', new Date().toISOString(), 'Total Tested', total, 'Pass Rate (%)', passRate, 'Avg Severity', avgSev, 'Class 1', c1, 'Class 2', c2, 'Reject', rej].map(csvEscape).join(','),
      '',
      [
        'Brick ID',
        'Batch Lot',
        'Timestamp',
        'Visual Source',
        'Acoustic Source',
        'Lighting Delta (dMu)',
        'Flaw Boxes',
        'Visual Severity',
        'Max Warpage (mm)',
        'Warpage Status',
        'Efflorescence (%)',
        'Efflorescence Class',
        'Firing Uniformity (%)',
        'Kiln Diagnosis',
        'Spectral Centroid (Hz)',
        'Decay Time (ms)',
        'Hi/Lo Energy Ratio',
        'Acoustic SNR (dB)',
        'SNR Valid',
        'Acoustic Severity',
        'Weights (Vis/Aco %)',
        'Combined Severity',
        'Critical Override',
        'Classification',
        'Root-Cause Diagnosis'
      ].map(csvEscape).join(',')
    ];

    records.forEach((r) => {
      lines.push(
        [
          r.brickId,
          r.batchLot,
          r.timestamp,
          r.visualSource,
          r.acousticSource,
          r.lightingDeltaMean,
          r.boxCount,
          r.visualSeverity,
          r.maxBowMm ?? 0,
          r.warpageStatus ?? 'Pass',
          r.efflorescencePct ?? 0,
          r.efflorescenceClass ?? 'Nil',
          r.firingUniformityPct ?? 100,
          r.kilnDiagnosis ?? 'Uniformly Fired',
          r.spectralCentroidHz,
          r.decayMs,
          r.hiLoRatio,
          r.snrDb,
          r.snrValid ? 'PASS' : 'LOW_SNR',
          r.acousticSeverity,
          `${r.visualWeightPct}/${r.acousticWeightPct}`,
          r.combinedSeverity,
          r.overrideTriggered ? r.overrideReasons.join('; ') : 'None',
          r.classification,
          r.diagnosisTitle
        ].map(csvEscape).join(',')
      );
    });

    return lines.join('\r\n');
  }

  global.BrickFusion = {
    evaluateUnit,
    generateAuditCSV
  };
})(window);
