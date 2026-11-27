export type DifficultyLevel = 'EASY' | 'MEDIUM' | 'HARD' | 'EXPERT';

export type BenchmarkCategory =
  | 'OBJECT_RECOGNITION'
  | 'OBJECT_COUNTING'
  | 'SPATIAL_REASONING'
  | 'PPE_COMPLIANCE'
  | 'HAZARD_DETECTION'
  | 'VISUAL_RELATIONSHIPS'
  | 'EVIDENCE_BASED_REASONING';

export const CATEGORY_LABELS: Record<BenchmarkCategory, string> = {
  OBJECT_RECOGNITION: 'Object Recognition',
  OBJECT_COUNTING: 'Object Counting',
  SPATIAL_REASONING: 'Spatial Reasoning',
  PPE_COMPLIANCE: 'PPE Compliance',
  HAZARD_DETECTION: 'Hazard Detection',
  VISUAL_RELATIONSHIPS: 'Visual Relationships',
  EVIDENCE_BASED_REASONING: 'Evidence-Based Reasoning',
};

export const DIFFICULTY_LEVELS: DifficultyLevel[] = ['EASY', 'MEDIUM', 'HARD', 'EXPERT'];
export const BENCHMARK_CATEGORIES: BenchmarkCategory[] = [
  'OBJECT_RECOGNITION',
  'OBJECT_COUNTING',
  'SPATIAL_REASONING',
  'PPE_COMPLIANCE',
  'HAZARD_DETECTION',
  'VISUAL_RELATIONSHIPS',
  'EVIDENCE_BASED_REASONING',
];

export interface BoundingBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SceneObject {
  id: string;
  category: string;
  displayLabel: string;
  visualTag?: string;
  worldPos: { x: number; y: number; z: number };
  bbox: BoundingBox;
  visibilityRatio: number;
  visible: boolean;
  occludedBy: string[];
  zoneMembership: string[];
  attributes: Record<string, unknown>;
}

export interface SceneManifest {
  sceneId: string;
  seed: string;
  difficulty: DifficultyLevel;
  environmentPreset: string;
  imageUrl: string;
  dimensions: { width: number; height: number };
  camera: { panX: number; elevationMeters: number; angleDeg: number; fovPx: number };
  lighting: { preset: string; ambientBrightness: number; contrastLevel: string };
  objects: SceneObject[];
  relationships: { type: string; subjectId: string; targetId: string; description: string }[];
  safetyConditions: {
    emergencyExitObstructed: boolean;
    fireExtinguisherObstructed: boolean;
    walkwayBlocked: boolean;
    activeSpillsCount: number;
    improperlyStoredCount: number;
    ppeViolationsCount: number;
    unsafeForkliftProximity: boolean;
    overallCompliant: boolean;
  };
  rendererConfig: { engine: string; version: string; resolution: string };
  imageSha256: string;
  createdAt: string;
}

export interface BenchmarkTask {
  taskId: string;
  sceneId: string;
  imageUrl: string;
  category: BenchmarkCategory;
  difficulty: DifficultyLevel;
  question: string;
  expectedAnswer: string;
  answerFormat: 'integer' | 'yes_no' | 'short_text' | 'evidence_list';
  groundTruthObjectIds: string[];
  evidenceSummary: string;
  validationStatus: 'VALID' | 'REJECTED';
  rejectionReason: string | null;
  validationChecks: { name: string; passed: boolean; detail: string }[];
  scoringMethod: string;
  ruleKey: string;
  isAdversarialCandidate?: boolean;
  createdAt: string;
}

export interface ModelAdapterStatus {
  id: string;
  name: string;
  provider: string;
  modelSlug: string;
  isDemo: boolean;
  configured: boolean;
  description: string;
}

export interface EvaluationRun {
  runId: string;
  datasetVersion: string;
  modelId: string;
  modelName: string;
  provider: string;
  isDemo: boolean;
  categories: BenchmarkCategory[];
  difficulties: DifficultyLevel[];
  status: string;
  totalTasks: number;
  completedTasks: number;
  overallAccuracy: number;
  ciLow: number;
  ciHigh: number;
  avgLatencyMs: number;
  totalCostUsd: number;
  invalidResponseRate: number;
  createdAt: string;
  completedAt: string | null;
}

export interface EvaluationPrediction {
  predictionId: string;
  runId: string;
  taskId: string;
  sceneId: string;
  modelId: string;
  provider: string;
  isDemo: boolean;
  category: BenchmarkCategory;
  difficulty: DifficultyLevel;
  question: string;
  expectedAnswer: string;
  rawResponse: string;
  normalizedPrediction: string;
  isCorrect: boolean;
  isInvalidResponse: boolean;
  handledUncertainty: boolean;
  absoluteCountingError: number | null;
  latencyMs: number;
  estimatedCostUsd: number | null;
  manualOverrideStatus: 'CORRECT' | 'INCORRECT' | null;
  manualReviewNote: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface OverviewData {
  totalImages: number;
  totalTasks: number;
  validTasks: number;
  rejectedTasks: number;
  categoriesCount: number;
  evaluationsCompleted: number;
  liveEvaluationsCompleted: number;
  overallAccuracy: number | null;
  overallCi: { low: number; high: number } | null;
  accuracyIsDemoOnly: boolean;
  byDifficulty: {
    difficulty: DifficultyLevel;
    taskCount: number;
    evaluatedCount: number;
    accuracy: number;
    ciLow: number;
    ciHigh: number;
  }[];
  byCategory: {
    category: BenchmarkCategory;
    taskCount: number;
    evaluatedCount: number;
    accuracy: number;
  }[];
  recentRuns: EvaluationRun[];
  recentScenes: {
    sceneId: string;
    seed: string;
    difficulty: DifficultyLevel;
    environmentPreset: string;
    imageUrl: string;
    objectCount: number;
    createdAt: string;
  }[];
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
