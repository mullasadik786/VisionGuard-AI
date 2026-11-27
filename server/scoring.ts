import type {
  AnswerFormat,
  BenchmarkCategory,
  DifficultyLevel,
  EvaluationPrediction,
  SceneManifest,
  ScoringMethod,
} from './types.ts';

export function normalizeResponse(raw: string, answerFormat: AnswerFormat): {
  normalized: string;
  isInvalid: boolean;
  handledUncertainty: boolean;
} {
  const cleaned = raw.replace(/[*_`]/g, '').trim();
  if (!cleaned) {
    return { normalized: '', isInvalid: true, handledUncertainty: false };
  }

  const lower = cleaned.toLowerCase();
  const uncertaintyPatterns = [
    'cannot determine',
    'not visible',
    'obscured',
    'uncertain',
    'insufficient evidence',
    'unable to tell',
  ];
  const handledUncertainty = uncertaintyPatterns.some((p) => lower.includes(p));

  if (answerFormat === 'integer') {
    const match = cleaned.match(/\b(\d+)\b/);
    if (!match) {
      return { normalized: cleaned, isInvalid: true, handledUncertainty };
    }
    return { normalized: match[1], isInvalid: false, handledUncertainty };
  }

  if (answerFormat === 'yes_no') {
    if (/^\s*yes\b/i.test(cleaned) || /\byes\b/i.test(cleaned.split(/\s+/)[0] || '')) {
      return { normalized: 'Yes', isInvalid: false, handledUncertainty };
    }
    if (/^\s*no\b/i.test(cleaned) || /\bno\b/i.test(cleaned.split(/\s+/)[0] || '')) {
      return { normalized: 'No', isInvalid: false, handledUncertainty };
    }
    if (lower.includes('yes') && !lower.includes('no')) {
      return { normalized: 'Yes', isInvalid: false, handledUncertainty };
    }
    if (lower.includes('no') && !lower.includes('yes')) {
      return { normalized: 'No', isInvalid: false, handledUncertainty };
    }
    return { normalized: cleaned, isInvalid: true, handledUncertainty };
  }

  if (answerFormat === 'short_text') {
    // Check for worker tags like W1, W2
    const tagMatch = cleaned.match(/\b(W\d+)\b/i);
    if (tagMatch) {
      return { normalized: tagMatch[1].toUpperCase(), isInvalid: false, handledUncertainty };
    }
    if (/\bin front\b/i.test(cleaned)) {
      return { normalized: 'In front of', isInvalid: false, handledUncertainty };
    }
    if (/\bbehind\b/i.test(cleaned)) {
      return { normalized: 'Behind', isInvalid: false, handledUncertainty };
    }
    return { normalized: cleaned.replace(/\.$/, ''), isInvalid: false, handledUncertainty };
  }

  // evidence_list
  return { normalized: cleaned.replace(/\.$/, ''), isInvalid: false, handledUncertainty };
}

function tokenizeSet(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[,;|\n]+/)
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

function tokenOverlapScore(pred: string, expected: string): number {
  const pLower = pred.toLowerCase();
  const eItems = Array.from(tokenizeSet(expected));
  if (eItems.length === 0) return 0;

  let matched = 0;
  for (const item of eItems) {
    // Match full phrase or all significant keywords (>= 4 chars)
    if (pLower.includes(item)) {
      matched++;
    } else {
      const keywords = item.split(/\s+/).filter((w) => w.length >= 4);
      if (keywords.length > 0 && keywords.every((kw) => pLower.includes(kw))) {
        matched++;
      }
    }
  }
  const pItems = Array.from(tokenizeSet(pred));
  const precision = pItems.length > 0 ? matched / pItems.length : 0;
  const recall = matched / eItems.length;
  if (precision + recall === 0) return 0;
  return (2 * precision * recall) / (precision + recall);
}

export function scorePrediction(params: {
  rawResponse: string;
  expectedAnswer: string;
  answerFormat: AnswerFormat;
  scoringMethod: ScoringMethod;
}): {
  normalizedPrediction: string;
  isCorrect: boolean;
  isInvalidResponse: boolean;
  handledUncertainty: boolean;
  absoluteCountingError: number | null;
} {
  const { normalized, isInvalid, handledUncertainty } = normalizeResponse(
    params.rawResponse,
    params.answerFormat,
  );

  if (isInvalid) {
    return {
      normalizedPrediction: normalized,
      isCorrect: false,
      isInvalidResponse: true,
      handledUncertainty,
      absoluteCountingError: null,
    };
  }

  if (params.scoringMethod === 'exact_integer') {
    const pNum = Number.parseInt(normalized, 10);
    const eNum = Number.parseInt(params.expectedAnswer, 10);
    const validNums = Number.isFinite(pNum) && Number.isFinite(eNum);
    return {
      normalizedPrediction: normalized,
      isCorrect: validNums && pNum === eNum,
      isInvalidResponse: !validNums,
      handledUncertainty,
      absoluteCountingError: validNums ? Math.abs(pNum - eNum) : null,
    };
  }

  if (params.scoringMethod === 'exact_binary' || params.scoringMethod === 'deterministic_spatial') {
    const isCorrect = normalized.toLowerCase() === params.expectedAnswer.trim().toLowerCase();
    return {
      normalizedPrediction: normalized,
      isCorrect,
      isInvalidResponse: false,
      handledUncertainty,
      absoluteCountingError: null,
    };
  }

  if (params.scoringMethod === 'set_f1') {
    if (params.expectedAnswer.toLowerCase() === 'none' || params.expectedAnswer.toLowerCase() === 'no hazards detected') {
      const isCorrect =
        normalized.toLowerCase() === params.expectedAnswer.toLowerCase() ||
        normalized.toLowerCase().includes('none') ||
        normalized.toLowerCase().includes('no hazard');
      return {
        normalizedPrediction: normalized,
        isCorrect,
        isInvalidResponse: false,
        handledUncertainty,
        absoluteCountingError: null,
      };
    }
    const f1 = tokenOverlapScore(normalized, params.expectedAnswer);
    return {
      normalizedPrediction: normalized,
      isCorrect: f1 >= 0.65,
      isInvalidResponse: false,
      handledUncertainty,
      absoluteCountingError: null,
    };
  }

  const isCorrect = normalized.toLowerCase() === params.expectedAnswer.trim().toLowerCase();
  return {
    normalizedPrediction: normalized,
    isCorrect,
    isInvalidResponse: false,
    handledUncertainty,
    absoluteCountingError: null,
  };
}

/** 95% Wilson score confidence interval for binomial proportion */
export function wilsonConfidenceInterval(
  correct: number,
  total: number,
): { accuracy: number; ciLow: number; ciHigh: number } {
  if (total === 0) return { accuracy: 0, ciLow: 0, ciHigh: 0 };
  const z = 1.96;
  const p = correct / total;
  const denom = 1 + (z * z) / total;
  const center = (p + (z * z) / (2 * total)) / denom;
  const halfWidth = (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / denom;
  return {
    accuracy: Number((p * 100).toFixed(1)),
    ciLow: Number((Math.max(0, center - halfWidth) * 100).toFixed(1)),
    ciHigh: Number((Math.min(1, center + halfWidth) * 100).toFixed(1)),
  };
}

export function effectiveIsCorrect(p: EvaluationPrediction): boolean {
  if (p.manualOverrideStatus === 'CORRECT') return true;
  if (p.manualOverrideStatus === 'INCORRECT') return false;
  return p.isCorrect;
}

export interface FailureAnalysisSummary {
  totalPredictions: number;
  totalErrors: number;
  byCategory: {
    category: BenchmarkCategory;
    total: number;
    correct: number;
    accuracy: number;
    ciLow: number;
    ciHigh: number;
  }[];
  byDifficulty: {
    difficulty: DifficultyLevel;
    total: number;
    correct: number;
    accuracy: number;
    ciLow: number;
    ciHigh: number;
  }[];
  byLighting: {
    lighting: string;
    total: number;
    correct: number;
    accuracy: number;
  }[];
  errorModes: {
    countingErrors: number;
    meanAbsoluteCountingError: number | null;
    falseHazardDetections: number;
    missedPpeViolations: number;
    spatialFailures: number;
    lowLightAccuracy: number | null;
    normalLightAccuracy: number | null;
    lookalikeConfusionErrors: number;
    invalidResponses: number;
  };
  failureExamples: {
    predictionId: string;
    sceneId: string;
    imageUrl: string;
    modelId: string;
    isDemo: boolean;
    category: BenchmarkCategory;
    difficulty: DifficultyLevel;
    question: string;
    expectedAnswer: string;
    predictedAnswer: string;
    lighting: string;
  }[];
}

export function computeFailureAnalysis(
  predictions: EvaluationPrediction[],
  manifestsByScene: Map<string, SceneManifest>,
): FailureAnalysisSummary {
  const totalPredictions = predictions.length;
  const errors = predictions.filter((p) => !effectiveIsCorrect(p));

  const categories = Array.from(new Set(predictions.map((p) => p.category)));
  const byCategory = categories.map((cat) => {
    const sub = predictions.filter((p) => p.category === cat);
    const correct = sub.filter(effectiveIsCorrect).length;
    const ci = wilsonConfidenceInterval(correct, sub.length);
    return { category: cat, total: sub.length, correct, ...ci };
  });

  const diffs: DifficultyLevel[] = ['EASY', 'MEDIUM', 'HARD', 'EXPERT'];
  const byDifficulty = diffs
    .map((diff) => {
      const sub = predictions.filter((p) => p.difficulty === diff);
      if (sub.length === 0) return null;
      const correct = sub.filter(effectiveIsCorrect).length;
      const ci = wilsonConfidenceInterval(correct, sub.length);
      return { difficulty: diff, total: sub.length, correct, ...ci };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const lightingGroups = new Map<string, { total: number; correct: number }>();
  for (const p of predictions) {
    const manifest = manifestsByScene.get(p.sceneId);
    const preset = manifest?.environmentPreset || 'unknown';
    const cur = lightingGroups.get(preset) || { total: 0, correct: 0 };
    cur.total++;
    if (effectiveIsCorrect(p)) cur.correct++;
    lightingGroups.set(preset, cur);
  }
  const byLighting = Array.from(lightingGroups.entries()).map(([lighting, v]) => ({
    lighting,
    total: v.total,
    correct: v.correct,
    accuracy: v.total > 0 ? Number(((v.correct / v.total) * 100).toFixed(1)) : 0,
  }));

  const countingPreds = predictions.filter((p) => p.absoluteCountingError !== null);
  const countingErrors = errors.filter((p) => p.category === 'OBJECT_COUNTING').length;
  const meanAbsoluteCountingError =
    countingPreds.length > 0
      ? Number(
          (
            countingPreds.reduce((acc, p) => acc + (p.absoluteCountingError || 0), 0) /
            countingPreds.length
          ).toFixed(2),
        )
      : null;

  const falseHazardDetections = errors.filter(
    (p) =>
      p.category === 'HAZARD_DETECTION' &&
      p.expectedAnswer === 'No' &&
      p.normalizedPrediction === 'Yes',
  ).length;

  const missedPpeViolations = errors.filter((p) => p.category === 'PPE_COMPLIANCE').length;
  const spatialFailures = errors.filter(
    (p) => p.category === 'SPATIAL_REASONING' || p.category === 'VISUAL_RELATIONSHIPS',
  ).length;

  const lookalikeConfusionErrors = errors.filter(
    (p) =>
      p.category === 'OBJECT_RECOGNITION' &&
      p.question.toLowerCase().includes('cylindrical containers'),
  ).length;

  const lowLightPreds = predictions.filter((p) => {
    const m = manifestsByScene.get(p.sceneId);
    return m?.lighting.contrastLevel === 'low_light';
  });
  const normalLightPreds = predictions.filter((p) => {
    const m = manifestsByScene.get(p.sceneId);
    return m?.lighting.contrastLevel === 'normal';
  });

  const lowLightAccuracy =
    lowLightPreds.length > 0
      ? Number(
          ((lowLightPreds.filter(effectiveIsCorrect).length / lowLightPreds.length) * 100).toFixed(1),
        )
      : null;
  const normalLightAccuracy =
    normalLightPreds.length > 0
      ? Number(
          (
            (normalLightPreds.filter(effectiveIsCorrect).length / normalLightPreds.length) *
            100
          ).toFixed(1),
        )
      : null;

  const failureExamples = errors.slice(0, 12).map((e) => ({
    predictionId: e.predictionId,
    sceneId: e.sceneId,
    imageUrl: `/api/images/${e.sceneId}.png`,
    modelId: e.modelId,
    isDemo: e.isDemo,
    category: e.category,
    difficulty: e.difficulty,
    question: e.question,
    expectedAnswer: e.expectedAnswer,
    predictedAnswer: e.normalizedPrediction || e.rawResponse,
    lighting: manifestsByScene.get(e.sceneId)?.environmentPreset || 'unknown',
  }));

  return {
    totalPredictions,
    totalErrors: errors.length,
    byCategory,
    byDifficulty,
    byLighting,
    errorModes: {
      countingErrors,
      meanAbsoluteCountingError,
      falseHazardDetections,
      missedPpeViolations,
      spatialFailures,
      lowLightAccuracy,
      normalLightAccuracy,
      lookalikeConfusionErrors,
      invalidResponses: predictions.filter((p) => p.isInvalidResponse).length,
    },
    failureExamples,
  };
}
