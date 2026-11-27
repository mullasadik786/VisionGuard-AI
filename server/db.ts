import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { generateSceneManifest } from './sceneGenerator.ts';
import { renderAndSaveScenePng } from './sceneRenderer.ts';
import { generateTasksForScene } from './taskGenerator.ts';
import { validateBenchmarkTask } from './validator.ts';
import type {
  BenchmarkCategory,
  BenchmarkTask,
  DifficultyLevel,
  EnvironmentPreset,
  EvaluationPrediction,
  EvaluationRun,
  SceneManifest,
} from './types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.resolve(DATA_DIR, 'visionguard.db');

fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS scenes (
    scene_id TEXT PRIMARY KEY,
    seed TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    environment_preset TEXT NOT NULL,
    image_path TEXT NOT NULL,
    image_sha256 TEXT NOT NULL,
    manifest_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tasks (
    task_id TEXT PRIMARY KEY,
    scene_id TEXT NOT NULL,
    image_url TEXT NOT NULL,
    category TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    question TEXT NOT NULL,
    expected_answer TEXT NOT NULL,
    answer_format TEXT NOT NULL,
    ground_truth_object_ids_json TEXT NOT NULL,
    evidence_summary TEXT NOT NULL,
    validation_status TEXT NOT NULL,
    rejection_reason TEXT,
    validation_checks_json TEXT NOT NULL,
    scoring_method TEXT NOT NULL,
    rule_key TEXT NOT NULL,
    is_adversarial_candidate INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (scene_id) REFERENCES scenes(scene_id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS evaluation_runs (
    run_id TEXT PRIMARY KEY,
    dataset_version TEXT NOT NULL,
    model_id TEXT NOT NULL,
    model_name TEXT NOT NULL,
    provider TEXT NOT NULL,
    is_demo INTEGER NOT NULL,
    categories_json TEXT NOT NULL,
    difficulties_json TEXT NOT NULL,
    status TEXT NOT NULL,
    total_tasks INTEGER NOT NULL,
    completed_tasks INTEGER NOT NULL,
    overall_accuracy REAL NOT NULL,
    ci_low REAL NOT NULL,
    ci_high REAL NOT NULL,
    avg_latency_ms REAL NOT NULL,
    total_cost_usd REAL NOT NULL,
    invalid_response_rate REAL NOT NULL,
    created_at TEXT NOT NULL,
    completed_at TEXT
  );

  CREATE TABLE IF NOT EXISTS evaluation_predictions (
    prediction_id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL,
    task_id TEXT NOT NULL,
    scene_id TEXT NOT NULL,
    model_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    is_demo INTEGER NOT NULL,
    category TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    question TEXT NOT NULL,
    expected_answer TEXT NOT NULL,
    raw_response TEXT NOT NULL,
    normalized_prediction TEXT NOT NULL,
    is_correct INTEGER NOT NULL,
    is_invalid_response INTEGER NOT NULL,
    handled_uncertainty INTEGER NOT NULL,
    absolute_counting_error INTEGER,
    latency_ms INTEGER NOT NULL,
    estimated_cost_usd REAL,
    manual_override_status TEXT,
    manual_review_note TEXT,
    error_message TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (run_id) REFERENCES evaluation_runs(run_id) ON DELETE CASCADE
  );
`);

export function insertScene(manifest: SceneManifest): void {
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO scenes (
      scene_id, seed, difficulty, environment_preset, image_path, image_sha256, manifest_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    manifest.sceneId,
    manifest.seed,
    manifest.difficulty,
    manifest.environmentPreset,
    manifest.imagePath,
    manifest.imageSha256,
    JSON.stringify(manifest),
    manifest.createdAt,
  );
}

export function insertTask(task: BenchmarkTask): void {
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO tasks (
      task_id, scene_id, image_url, category, difficulty, question, expected_answer,
      answer_format, ground_truth_object_ids_json, evidence_summary, validation_status,
      rejection_reason, validation_checks_json, scoring_method, rule_key, is_adversarial_candidate, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    task.taskId,
    task.sceneId,
    task.imageUrl,
    task.category,
    task.difficulty,
    task.question,
    task.expectedAnswer,
    task.answerFormat,
    JSON.stringify(task.groundTruthObjectIds),
    task.evidenceSummary,
    task.validationStatus,
    task.rejectionReason,
    JSON.stringify(task.validationChecks),
    task.scoringMethod,
    task.ruleKey,
    task.isAdversarialCandidate ? 1 : 0,
    task.createdAt,
  );
}

export function getAllScenes(): SceneManifest[] {
  const rows = db.prepare('SELECT manifest_json FROM scenes ORDER BY created_at DESC').all() as {
    manifest_json: string;
  }[];
  return rows.map((r) => JSON.parse(r.manifest_json) as SceneManifest);
}

export function getSceneById(sceneId: string): SceneManifest | null {
  const row = db
    .prepare('SELECT manifest_json FROM scenes WHERE scene_id = ?')
    .get(sceneId) as { manifest_json: string } | undefined;
  return row ? (JSON.parse(row.manifest_json) as SceneManifest) : null;
}

function mapTaskRow(r: Record<string, unknown>): BenchmarkTask {
  return {
    taskId: String(r.task_id),
    sceneId: String(r.scene_id),
    imageUrl: String(r.image_url),
    category: String(r.category) as BenchmarkCategory,
    difficulty: String(r.difficulty) as DifficultyLevel,
    question: String(r.question),
    expectedAnswer: String(r.expected_answer),
    answerFormat: String(r.answer_format) as BenchmarkTask['answerFormat'],
    groundTruthObjectIds: JSON.parse(String(r.ground_truth_object_ids_json)),
    evidenceSummary: String(r.evidence_summary),
    validationStatus: String(r.validation_status) as 'VALID' | 'REJECTED',
    rejectionReason: r.rejection_reason ? String(r.rejection_reason) : null,
    validationChecks: JSON.parse(String(r.validation_checks_json)),
    scoringMethod: String(r.scoring_method) as BenchmarkTask['scoringMethod'],
    ruleKey: String(r.rule_key),
    isAdversarialCandidate: Boolean(r.is_adversarial_candidate),
    createdAt: String(r.created_at),
  };
}

export function getAllTasks(filters?: {
  category?: string;
  difficulty?: string;
  status?: string;
  sceneId?: string;
}): BenchmarkTask[] {
  const clauses: string[] = [];
  const params: string[] = [];
  if (filters?.category && filters.category !== 'ALL') {
    clauses.push('category = ?');
    params.push(filters.category);
  }
  if (filters?.difficulty && filters.difficulty !== 'ALL') {
    clauses.push('difficulty = ?');
    params.push(filters.difficulty);
  }
  if (filters?.status && filters.status !== 'ALL') {
    clauses.push('validation_status = ?');
    params.push(filters.status);
  }
  if (filters?.sceneId) {
    clauses.push('scene_id = ?');
    params.push(filters.sceneId);
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(`SELECT * FROM tasks ${where} ORDER BY created_at DESC, task_id ASC`)
    .all(...params) as Record<string, unknown>[];
  return rows.map(mapTaskRow);
}

export function insertEvaluationRun(run: EvaluationRun): void {
  db.prepare(`
    INSERT OR REPLACE INTO evaluation_runs (
      run_id, dataset_version, model_id, model_name, provider, is_demo,
      categories_json, difficulties_json, status, total_tasks, completed_tasks,
      overall_accuracy, ci_low, ci_high, avg_latency_ms, total_cost_usd,
      invalid_response_rate, created_at, completed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    run.runId,
    run.datasetVersion,
    run.modelId,
    run.modelName,
    run.provider,
    run.isDemo ? 1 : 0,
    JSON.stringify(run.categories),
    JSON.stringify(run.difficulties),
    run.status,
    run.totalTasks,
    run.completedTasks,
    run.overallAccuracy,
    run.ciLow,
    run.ciHigh,
    run.avgLatencyMs,
    run.totalCostUsd,
    run.invalidResponseRate,
    run.createdAt,
    run.completedAt,
  );
}

export function insertEvaluationPrediction(p: EvaluationPrediction): void {
  db.prepare(`
    INSERT OR REPLACE INTO evaluation_predictions (
      prediction_id, run_id, task_id, scene_id, model_id, provider, is_demo,
      category, difficulty, question, expected_answer, raw_response, normalized_prediction,
      is_correct, is_invalid_response, handled_uncertainty, absolute_counting_error,
      latency_ms, estimated_cost_usd, manual_override_status, manual_review_note,
      error_message, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    p.predictionId,
    p.runId,
    p.taskId,
    p.sceneId,
    p.modelId,
    p.provider,
    p.isDemo ? 1 : 0,
    p.category,
    p.difficulty,
    p.question,
    p.expectedAnswer,
    p.rawResponse,
    p.normalizedPrediction,
    p.isCorrect ? 1 : 0,
    p.isInvalidResponse ? 1 : 0,
    p.handledUncertainty ? 1 : 0,
    p.absoluteCountingError,
    p.latencyMs,
    p.estimatedCostUsd,
    p.manualOverrideStatus,
    p.manualReviewNote,
    p.errorMessage,
    p.createdAt,
  );
}

export function getAllEvaluationRuns(): EvaluationRun[] {
  const rows = db
    .prepare('SELECT * FROM evaluation_runs ORDER BY created_at DESC')
    .all() as Record<string, unknown>[];
  return rows.map((r) => ({
    runId: String(r.run_id),
    datasetVersion: String(r.dataset_version),
    modelId: String(r.model_id),
    modelName: String(r.model_name),
    provider: String(r.provider),
    isDemo: Boolean(r.is_demo),
    categories: JSON.parse(String(r.categories_json)),
    difficulties: JSON.parse(String(r.difficulties_json)),
    status: String(r.status) as EvaluationRun['status'],
    totalTasks: Number(r.total_tasks),
    completedTasks: Number(r.completed_tasks),
    overallAccuracy: Number(r.overall_accuracy),
    ciLow: Number(r.ci_low),
    ciHigh: Number(r.ci_high),
    avgLatencyMs: Number(r.avg_latency_ms),
    totalCostUsd: Number(r.total_cost_usd),
    invalidResponseRate: Number(r.invalid_response_rate),
    createdAt: String(r.created_at),
    completedAt: r.completed_at ? String(r.completed_at) : null,
  }));
}

export function getEvaluationPredictions(runId?: string): EvaluationPrediction[] {
  const rows = (
    runId
      ? db
          .prepare('SELECT * FROM evaluation_predictions WHERE run_id = ? ORDER BY created_at DESC')
          .all(runId)
      : db.prepare('SELECT * FROM evaluation_predictions ORDER BY created_at DESC').all()
  ) as Record<string, unknown>[];

  return rows.map((r) => ({
    predictionId: String(r.prediction_id),
    runId: String(r.run_id),
    taskId: String(r.task_id),
    sceneId: String(r.scene_id),
    modelId: String(r.model_id),
    provider: String(r.provider),
    isDemo: Boolean(r.is_demo),
    category: String(r.category) as BenchmarkCategory,
    difficulty: String(r.difficulty) as DifficultyLevel,
    question: String(r.question),
    expectedAnswer: String(r.expected_answer),
    rawResponse: String(r.raw_response),
    normalizedPrediction: String(r.normalized_prediction),
    isCorrect: Boolean(r.is_correct),
    isInvalidResponse: Boolean(r.is_invalid_response),
    handledUncertainty: Boolean(r.handled_uncertainty),
    absoluteCountingError:
      r.absolute_counting_error !== null ? Number(r.absolute_counting_error) : null,
    latencyMs: Number(r.latency_ms),
    estimatedCostUsd: r.estimated_cost_usd !== null ? Number(r.estimated_cost_usd) : null,
    manualOverrideStatus: r.manual_override_status
      ? (String(r.manual_override_status) as 'CORRECT' | 'INCORRECT')
      : null,
    manualReviewNote: r.manual_review_note ? String(r.manual_review_note) : null,
    errorMessage: r.error_message ? String(r.error_message) : null,
    createdAt: String(r.created_at),
  }));
}

export function updatePredictionManualReview(
  predictionId: string,
  status: 'CORRECT' | 'INCORRECT' | null,
  note: string | null,
): EvaluationPrediction | null {
  db.prepare(
    'UPDATE evaluation_predictions SET manual_override_status = ?, manual_review_note = ? WHERE prediction_id = ?',
  ).run(status, note, predictionId);
  const row = db
    .prepare('SELECT * FROM evaluation_predictions WHERE prediction_id = ?')
    .get(predictionId) as Record<string, unknown> | undefined;
  if (!row) return null;
  return getEvaluationPredictions(String(row.run_id)).find(
    (p) => p.predictionId === predictionId,
  ) || null;
}

export function seedInitialBenchmarkDataIfEmpty(): void {
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM scenes').get() as { cnt: number };
  if (countRow.cnt > 0) return;

  const presets: { seed: string; difficulty: DifficultyLevel; preset: EnvironmentPreset }[] = [
    { seed: 'vg-bay-001', difficulty: 'EASY', preset: 'daylight_bay' },
    { seed: 'vg-bay-002', difficulty: 'EASY', preset: 'daylight_bay' },
    { seed: 'vg-bay-003', difficulty: 'MEDIUM', preset: 'high_glare_loading' },
    { seed: 'vg-bay-004', difficulty: 'MEDIUM', preset: 'daylight_bay' },
    { seed: 'vg-bay-005', difficulty: 'HARD', preset: 'dim_storage' },
    { seed: 'vg-bay-006', difficulty: 'HARD', preset: 'night_shift_amber' },
    { seed: 'vg-bay-007', difficulty: 'EXPERT', preset: 'dim_storage' },
    { seed: 'vg-bay-008', difficulty: 'EXPERT', preset: 'high_glare_loading' },
  ];

  const existingTasks: BenchmarkTask[] = [];
  for (const cfg of presets) {
    const manifest = generateSceneManifest({
      seed: cfg.seed,
      difficulty: cfg.difficulty,
      environmentPreset: cfg.preset,
    });
    renderAndSaveScenePng(manifest);
    insertScene(manifest);

    // Include adversarial candidate on HARD/EXPERT scenes so validator demonstrates real rejection
    const rawTasks = generateTasksForScene(manifest, {
      includeAdversarialCandidates: cfg.difficulty === 'HARD' || cfg.difficulty === 'EXPERT',
    });
    for (const rawTask of rawTasks) {
      const validated = validateBenchmarkTask(rawTask, manifest, existingTasks);
      existingTasks.push(validated);
      insertTask(validated);
    }
  }
}
