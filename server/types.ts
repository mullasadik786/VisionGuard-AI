export const DIFFICULTY_LEVELS = ['EASY', 'MEDIUM', 'HARD', 'EXPERT'] as const;
export type DifficultyLevel = (typeof DIFFICULTY_LEVELS)[number];

export const BENCHMARK_CATEGORIES = [
  'OBJECT_RECOGNITION',
  'OBJECT_COUNTING',
  'SPATIAL_REASONING',
  'PPE_COMPLIANCE',
  'HAZARD_DETECTION',
  'VISUAL_RELATIONSHIPS',
  'EVIDENCE_BASED_REASONING',
] as const;
export type BenchmarkCategory = (typeof BENCHMARK_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<BenchmarkCategory, string> = {
  OBJECT_RECOGNITION: 'Object Recognition',
  OBJECT_COUNTING: 'Object Counting',
  SPATIAL_REASONING: 'Spatial Reasoning',
  PPE_COMPLIANCE: 'PPE Compliance',
  HAZARD_DETECTION: 'Hazard Detection',
  VISUAL_RELATIONSHIPS: 'Visual Relationships',
  EVIDENCE_BASED_REASONING: 'Evidence-Based Reasoning',
};

export const ENVIRONMENT_PRESETS = [
  'daylight_bay',
  'dim_storage',
  'high_glare_loading',
  'night_shift_amber',
] as const;
export type EnvironmentPreset = (typeof ENVIRONMENT_PRESETS)[number];

export type ObjectCategory =
  | 'worker'
  | 'safety_helmet'
  | 'hard_hat_lookalike'
  | 'forklift'
  | 'pallet_truck'
  | 'storage_rack'
  | 'pallet'
  | 'warning_sign'
  | 'emergency_exit'
  | 'fire_extinguisher'
  | 'restricted_zone'
  | 'spill'
  | 'walkway'
  | 'crate';

export interface BoundingBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface WorldPosition {
  x: number; // meters left/right (-8 to +8)
  y: number; // meters height (0 = floor)
  z: number; // meters depth from camera (3 to 18)
}

export interface SceneObject {
  id: string;
  category: ObjectCategory;
  displayLabel: string;
  visualTag?: string; // Rendered directly inside the image when needed (e.g., "W1", "W2")
  worldPos: WorldPosition;
  worldSize: { w: number; h: number; d: number };
  orientationDeg: number;
  bbox: BoundingBox;
  visibilityRatio: number; // 0.0 to 1.0 unoccluded ratio
  visible: boolean; // visibilityRatio >= 0.25
  occludedBy: string[];
  zoneMembership: string[];
  attributes: Record<string, string | number | boolean | string[]>;
}

export interface SceneRelationship {
  type:
    | 'nearest_worker_to_forklift'
    | 'in_front_of'
    | 'behind'
    | 'inside_zone'
    | 'obstructs'
    | 'beside_sign'
    | 'occludes';
  subjectId: string;
  targetId: string;
  distanceMeters?: number;
  description: string;
}

export interface SafetyConditions {
  emergencyExitObstructed: boolean;
  fireExtinguisherObstructed: boolean;
  walkwayBlocked: boolean;
  activeSpillsCount: number;
  improperlyStoredCount: number;
  ppeViolationsCount: number;
  unsafeForkliftProximity: boolean;
  overallCompliant: boolean;
}

export interface CameraConfig {
  panX: number; // -2.5 to 2.5
  elevationMeters: number; // 2.1 to 4.2
  angleDeg: number; // -14 to +14
  fovPx: number; // 780 to 940
}

export interface LightingConfig {
  preset: EnvironmentPreset;
  ambientBrightness: number; // 0.35 to 1.0
  shadowAngleDeg: number;
  shadowOpacity: number;
  glareIntensity: number;
  contrastLevel: 'normal' | 'low_light' | 'high_glare';
}

export interface SceneManifest {
  sceneId: string;
  seed: string;
  difficulty: DifficultyLevel;
  environmentPreset: EnvironmentPreset;
  dimensions: { width: number; height: number };
  camera: CameraConfig;
  lighting: LightingConfig;
  objects: SceneObject[];
  relationships: SceneRelationship[];
  safetyConditions: SafetyConditions;
  rendererConfig: {
    engine: string;
    version: string;
    resolution: string;
  };
  imagePath: string;
  imageSha256: string;
  createdAt: string;
}

export type AnswerFormat = 'integer' | 'yes_no' | 'short_text' | 'evidence_list';
export type ScoringMethod =
  | 'exact_integer'
  | 'exact_binary'
  | 'normalized_text'
  | 'set_f1'
  | 'deterministic_spatial';

export interface BenchmarkTask {
  taskId: string;
  sceneId: string;
  imageUrl: string;
  category: BenchmarkCategory;
  difficulty: DifficultyLevel;
  question: string;
  expectedAnswer: string;
  answerFormat: AnswerFormat;
  groundTruthObjectIds: string[];
  evidenceSummary: string;
  validationStatus: 'VALID' | 'REJECTED';
  rejectionReason: string | null;
  validationChecks: {
    name: string;
    passed: boolean;
    detail: string;
  }[];
  scoringMethod: ScoringMethod;
  ruleKey: string;
  isAdversarialCandidate?: boolean;
  createdAt: string;
}

export interface ModelFacingTask {
  taskId: string;
  sceneId: string;
  imageUrl: string;
  category: BenchmarkCategory;
  difficulty: DifficultyLevel;
  question: string;
  answerFormat: AnswerFormat;
  formatInstruction: string;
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

export interface EvaluationRun {
  runId: string;
  datasetVersion: string;
  modelId: string;
  modelName: string;
  provider: string;
  isDemo: boolean;
  categories: BenchmarkCategory[];
  difficulties: DifficultyLevel[];
  status: 'RUNNING' | 'COMPLETED' | 'FAILED';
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
