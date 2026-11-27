import JSZip from 'jszip';
import fs from 'node:fs';
import { getSceneById } from './db.ts';
import { getSafeSceneImagePath } from './sceneRenderer.ts';
import { buildModelFacingTask } from './validator.ts';
import type { BenchmarkTask, SceneManifest } from './types.ts';

export function buildModelInputJsonl(tasks: BenchmarkTask[]): string {
  const validOnly = tasks.filter((t) => t.validationStatus === 'VALID');
  return validOnly.map((t) => JSON.stringify(buildModelFacingTask(t))).join('\n');
}

export function buildEvaluatorGroundTruthJsonl(tasks: BenchmarkTask[]): string {
  return tasks
    .map((t) =>
      JSON.stringify({
        taskId: t.taskId,
        sceneId: t.sceneId,
        category: t.category,
        difficulty: t.difficulty,
        question: t.question,
        expectedAnswer: t.expectedAnswer,
        answerFormat: t.answerFormat,
        scoringMethod: t.scoringMethod,
        groundTruthObjectIds: t.groundTruthObjectIds,
        evidenceSummary: t.evidenceSummary,
        validationStatus: t.validationStatus,
        rejectionReason: t.rejectionReason,
      }),
    )
    .join('\n');
}

function escapeCsvCell(val: string): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildTasksCsv(tasks: BenchmarkTask[], includeGroundTruth: boolean): string {
  const headers = includeGroundTruth
    ? [
        'taskId',
        'sceneId',
        'category',
        'difficulty',
        'question',
        'answerFormat',
        'expectedAnswer',
        'scoringMethod',
        'validationStatus',
        'rejectionReason',
      ]
    : ['taskId', 'sceneId', 'category', 'difficulty', 'question', 'answerFormat', 'formatInstruction'];

  const rows = tasks.map((t) => {
    if (includeGroundTruth) {
      return [
        t.taskId,
        t.sceneId,
        t.category,
        t.difficulty,
        t.question,
        t.answerFormat,
        t.expectedAnswer,
        t.scoringMethod,
        t.validationStatus,
        t.rejectionReason || '',
      ]
        .map(escapeCsvCell)
        .join(',');
    }
    const mf = buildModelFacingTask(t);
    return [
      mf.taskId,
      mf.sceneId,
      mf.category,
      mf.difficulty,
      mf.question,
      mf.answerFormat,
      mf.formatInstruction,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

export async function buildDatasetZipBuffer(
  tasks: BenchmarkTask[],
  scenes: SceneManifest[],
  datasetVersion = 'v1.0.0',
): Promise<Buffer> {
  const zip = new JSZip();
  const validTasks = tasks.filter((t) => t.validationStatus === 'VALID');
  const rejectedTasks = tasks.filter((t) => t.validationStatus === 'REJECTED');

  // 1. Model-facing package (ZERO ground truth or manifests!)
  const modelDir = zip.folder('model_inputs')!;
  modelDir.file('tasks.jsonl', buildModelInputJsonl(validTasks));
  modelDir.file(
    'tasks.json',
    JSON.stringify(validTasks.map(buildModelFacingTask), null, 2),
  );
  modelDir.file('tasks.csv', buildTasksCsv(validTasks, false));

  const imgDir = modelDir.folder('images')!;
  const includedScenes = new Set(validTasks.map((t) => t.sceneId));
  for (const sceneId of includedScenes) {
    const imgPath = getSafeSceneImagePath(sceneId);
    if (imgPath) {
      imgDir.file(`${sceneId}.png`, fs.readFileSync(imgPath));
    }
  }

  // 2. Evaluator-only package (kept strictly separate from model_inputs)
  const evalDir = zip.folder('evaluator_only')!;
  evalDir.file('ground_truth.jsonl', buildEvaluatorGroundTruthJsonl(validTasks));
  evalDir.file('ground_truth.csv', buildTasksCsv(validTasks, true));
  evalDir.file(
    'validation_report.json',
    JSON.stringify(
      {
        datasetVersion,
        exportedAt: new Date().toISOString(),
        totalTasks: tasks.length,
        validTasks: validTasks.length,
        rejectedTasks: rejectedTasks.length,
        rejectedDetails: rejectedTasks.map((r) => ({
          taskId: r.taskId,
          sceneId: r.sceneId,
          question: r.question,
          rejectionReason: r.rejectionReason,
        })),
      },
      null,
      2,
    ),
  );

  const manifestsDir = evalDir.folder('scene_manifests')!;
  for (const scene of scenes) {
    const fresh = getSceneById(scene.sceneId) || scene;
    manifestsDir.file(`${fresh.sceneId}.json`, JSON.stringify(fresh, null, 2));
  }

  // 3. Top-level reproducibility metadata & documentation
  zip.file(
    'config.json',
    JSON.stringify(
      {
        benchmark: 'VisionGuard AI',
        datasetVersion,
        exportedAt: new Date().toISOString(),
        seeds: scenes.map((s) => ({
          sceneId: s.sceneId,
          seed: s.seed,
          difficulty: s.difficulty,
          environmentPreset: s.environmentPreset,
          imageSha256: s.imageSha256,
          rendererConfig: s.rendererConfig,
        })),
      },
      null,
      2,
    ),
  );

  zip.file(
    'README.md',
    `# VisionGuard AI Benchmark Dataset (${datasetVersion})

## Structure & Leakage Isolation
- \`model_inputs/\`: Contains ONLY rendered PNG images and sanitized question prompts (\`tasks.jsonl\`, \`tasks.json\`, \`tasks.csv\`). Ground-truth answers, object manifests, and validation metadata are strictly excluded.
- \`evaluator_only/\`: Contains independent deterministic reference answers (\`ground_truth.jsonl\`), full scene manifests (\`scene_manifests/*.json\`), and quality validation reports (\`validation_report.json\`).
- \`config.json\`: Deterministic seeds, renderer configuration, and image SHA-256 digests for full reproducibility.

## Synthetic Benchmark Scope & Limitations
VisionGuard AI evaluates visual reasoning on deterministic synthetic industrial safety scenes. Strong accuracy on synthetic scenes measures structured visual capability under controlled conditions and does NOT alone certify real-world industrial safety deployment readiness.
`,
  );

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
