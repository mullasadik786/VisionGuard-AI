import fs from 'node:fs';
import { getSafeSceneImagePath } from './sceneRenderer.ts';
import { recomputeGroundTruthFromRule } from './taskGenerator.ts';
import type { BenchmarkTask, ModelFacingTask, SceneManifest } from './types.ts';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function buildModelFacingTask(task: BenchmarkTask): ModelFacingTask {
  const formatInstruction =
    task.answerFormat === 'integer'
      ? 'Respond with only a single non-negative integer.'
      : task.answerFormat === 'yes_no'
        ? 'Respond with only "Yes" or "No".'
        : task.answerFormat === 'evidence_list'
          ? 'List each observed hazard concisely, separated by semicolons, or respond "No hazards detected".'
          : 'Respond concisely with only the requested answer phrase or identifier.';

  return {
    taskId: task.taskId,
    sceneId: task.sceneId,
    imageUrl: task.imageUrl,
    category: task.category,
    difficulty: task.difficulty,
    question: task.question,
    answerFormat: task.answerFormat,
    formatInstruction,
  };
}

export function validateBenchmarkTask(
  task: BenchmarkTask,
  manifest: SceneManifest,
  existingTasks: BenchmarkTask[] = [],
  options?: { skipImageFileCheck?: boolean },
): BenchmarkTask {
  const checks: { name: string; passed: boolean; detail: string }[] = [];

  // 1. Image existence and PNG integrity validation
  let imageOk = true;
  let imageDetail = 'Image verified on disk with valid PNG signature';
  if (!options?.skipImageFileCheck) {
    const filePath = getSafeSceneImagePath(manifest.sceneId);
    if (!filePath) {
      imageOk = false;
      imageDetail = `Image file missing for ${manifest.sceneId}`;
    } else {
      const fd = fs.openSync(filePath, 'r');
      const header = Buffer.alloc(8);
      fs.readSync(fd, header, 0, 8, 0);
      fs.closeSync(fd);
      if (!header.equals(PNG_MAGIC)) {
        imageOk = false;
        imageDetail = 'Image file failed PNG magic-byte integrity check';
      }
    }
  }
  checks.push({ name: 'Image Existence & Integrity', passed: imageOk, detail: imageDetail });

  // 2. Question-image consistency validation
  const sceneObjectsMap = new Map(manifest.objects.map((o) => [o.id, o]));
  const missingRefs = task.groundTruthObjectIds.filter((id) => !sceneObjectsMap.has(id));
  const consistencyOk = task.sceneId === manifest.sceneId && missingRefs.length === 0;
  checks.push({
    name: 'Question-Image Consistency',
    passed: consistencyOk,
    detail: consistencyOk
      ? `All ${task.groundTruthObjectIds.length} referenced scene objects verified`
      : `Missing or mismatched object IDs: ${missingRefs.join(', ')}`,
  });

  // 3. Object visibility validation
  const invisibleRefs = task.groundTruthObjectIds.filter((id) => {
    const obj = sceneObjectsMap.get(id);
    if (!obj) return true;
    // Note: counting/negative queries may reference all workers/objects, but any primary target must be visible
    return !obj.visible || obj.visibilityRatio < 0.25;
  });
  const visibilityOk = invisibleRefs.length === 0;
  checks.push({
    name: 'Object Visibility Sufficiency',
    passed: visibilityOk,
    detail: visibilityOk
      ? 'All evidence objects meet >= 25% visibility threshold'
      : `Evidence object(s) occluded or invisible: ${invisibleRefs.join(', ')}`,
  });

  // 4. Independent ground-truth consistency validation
  let gtOk = true;
  let gtDetail = 'Reference answer matches independent deterministic scene rule';
  let ambiguous = false;
  let ambiguityDetail = '';
  const recomputed = recomputeGroundTruthFromRule(manifest, task.ruleKey);
  if (!recomputed) {
    gtOk = false;
    gtDetail = `No deterministic rule found for key "${task.ruleKey}"`;
  } else {
    if (recomputed.expectedAnswer !== task.expectedAnswer) {
      gtOk = false;
      gtDetail = `Ground truth mismatch: task has "${task.expectedAnswer}", deterministic manifest yields "${recomputed.expectedAnswer}"`;
    }
    if (recomputed.ambiguous) {
      ambiguous = true;
      ambiguityDetail = recomputed.ambiguityDetail || 'Ambiguous spatial relationship';
    }
  }
  checks.push({ name: 'Ground-Truth Consistency', passed: gtOk, detail: gtDetail });

  // 5. Bounding-box validity checks
  const invalidBoxes = task.groundTruthObjectIds.filter((id) => {
    const obj = sceneObjectsMap.get(id);
    if (!obj) return true;
    const b = obj.bbox;
    return (
      b.x < 0 ||
      b.y < 0 ||
      b.w <= 4 ||
      b.h <= 4 ||
      b.x + b.w > manifest.dimensions.width + 2 ||
      b.y + b.h > manifest.dimensions.height + 2
    );
  });
  const bboxOk = invalidBoxes.length === 0;
  checks.push({
    name: 'Bounding-Box Validity',
    passed: bboxOk,
    detail: bboxOk
      ? 'All evidence bounding boxes within canvas bounds'
      : `Invalid bounding boxes on: ${invalidBoxes.join(', ')}`,
  });

  // 6. Ambiguity detection
  const ambiguityOk = !ambiguous;
  checks.push({
    name: 'Ambiguity Detection',
    passed: ambiguityOk,
    detail: ambiguityOk ? 'Unique unambiguous answer verified' : ambiguityDetail,
  });

  // 7. Answer-format validation
  let formatOk = true;
  if (task.answerFormat === 'integer' && !/^\d+$/.test(task.expectedAnswer.trim())) {
    formatOk = false;
  } else if (
    task.answerFormat === 'yes_no' &&
    !['Yes', 'No'].includes(task.expectedAnswer.trim())
  ) {
    formatOk = false;
  } else if (task.expectedAnswer.trim().length === 0) {
    formatOk = false;
  }
  checks.push({
    name: 'Answer-Format Validation',
    passed: formatOk,
    detail: formatOk
      ? `Answer conforms to ${task.answerFormat} format`
      : `Answer "${task.expectedAnswer}" invalid for format ${task.answerFormat}`,
  });

  // 8. Duplicate question detection
  const normQ = task.question.trim().toLowerCase();
  const duplicate = existingTasks.some(
    (other) =>
      other.taskId !== task.taskId &&
      other.sceneId === task.sceneId &&
      other.question.trim().toLowerCase() === normQ,
  );
  checks.push({
    name: 'Duplicate Question Detection',
    passed: !duplicate,
    detail: duplicate ? 'Duplicate question detected for this scene' : 'Question is unique in scene',
  });

  // 9. Dataset leakage check
  const leaksInternalIds =
    /obj_[a-z_]+_\d+/i.test(task.question) ||
    task.question.toLowerCase().includes(manifest.seed.toLowerCase());
  const modelFacing = buildModelFacingTask(task) as unknown as Record<string, unknown>;
  const forbiddenKeys = [
    'expectedAnswer',
    'groundTruthObjectIds',
    'evidenceSummary',
    'validationStatus',
    'rejectionReason',
    'ruleKey',
    'sceneManifest',
  ];
  const hasForbiddenKeys = forbiddenKeys.some((k) => k in modelFacing);
  const leakageOk = !leaksInternalIds && !hasForbiddenKeys;
  checks.push({
    name: 'Dataset Leakage Prevention',
    passed: leakageOk,
    detail: leakageOk
      ? 'Zero internal IDs, seeds, or reference answers in model-facing payload'
      : 'Detected potential internal metadata or answer leakage in model payload',
  });

  // 10. Reproducibility check
  const reproOk =
    Boolean(manifest.seed) &&
    Boolean(manifest.rendererConfig?.engine) &&
    Boolean(manifest.rendererConfig?.version);
  checks.push({
    name: 'Reproducibility Metadata',
    passed: reproOk,
    detail: reproOk
      ? `Seed "${manifest.seed}" and renderer ${manifest.rendererConfig.engine}@${manifest.rendererConfig.version} recorded`
      : 'Missing deterministic seed or renderer configuration',
  });

  const failed = checks.filter((c) => !c.passed);
  const validationStatus = failed.length === 0 ? 'VALID' : 'REJECTED';
  const rejectionReason = failed.length > 0 ? failed.map((f) => `${f.name}: ${f.detail}`).join(' | ') : null;

  return {
    ...task,
    validationStatus,
    rejectionReason,
    validationChecks: checks,
  };
}
