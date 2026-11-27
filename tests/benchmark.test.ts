import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { createServerApp } from '../server.ts';
import { getModelAdapter, listAdapterStatuses } from '../server/adapters/modelAdapters.ts';
import { buildDatasetZipBuffer, buildModelInputJsonl } from '../server/exporter.ts';
import { generateSceneManifest } from '../server/sceneGenerator.ts';
import { renderAndSaveScenePng } from '../server/sceneRenderer.ts';
import { scorePrediction, wilsonConfidenceInterval } from '../server/scoring.ts';
import { generateTasksForScene } from '../server/taskGenerator.ts';
import { buildModelFacingTask, validateBenchmarkTask } from '../server/validator.ts';

describe('VisionGuard AI Core Benchmark Pipeline', () => {
  it('generates deterministic, reproducible scene manifests and identical PNG hashes for identical seeds', () => {
    const m1 = generateSceneManifest({
      seed: 'repro-test-seed-42',
      difficulty: 'HARD',
      environmentPreset: 'dim_storage',
      sceneId: 'scene_repro_test_a',
    });
    const r1 = renderAndSaveScenePng(m1);

    const m2 = generateSceneManifest({
      seed: 'repro-test-seed-42',
      difficulty: 'HARD',
      environmentPreset: 'dim_storage',
      sceneId: 'scene_repro_test_a',
    });
    const r2 = renderAndSaveScenePng(m2);

    expect(m1.objects).toEqual(m2.objects);
    expect(m1.safetyConditions).toEqual(m2.safetyConditions);
    expect(r1.sha256).toBe(r2.sha256);
    // Verify valid PNG magic bytes
    expect(r1.pngBuffer.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  });

  it('rejects a task whose expected answer conflicts with independent deterministic ground truth', () => {
    const manifest = generateSceneManifest({
      seed: 'gt-tamper-seed',
      difficulty: 'EASY',
      environmentPreset: 'daylight_bay',
      sceneId: 'scene_gt_tamper',
    });
    renderAndSaveScenePng(manifest);

    const tasks = generateTasksForScene(manifest);
    const workerCountTask = tasks.find((t) => t.ruleKey === 'count_visible_workers')!;
    expect(workerCountTask).toBeDefined();

    // Tamper with expectedAnswer
    const tampered = {
      ...workerCountTask,
      expectedAnswer: String(Number(workerCountTask.expectedAnswer) + 5),
    };

    const validated = validateBenchmarkTask(tampered, manifest, []);
    expect(validated.validationStatus).toBe('REJECTED');
    expect(validated.rejectionReason).toContain('Ground-Truth Consistency');
  });

  it('rejects a task referencing an invisible or occluded object as evidence', () => {
    const manifest = generateSceneManifest({
      seed: 'occlusion-reject-seed',
      difficulty: 'EXPERT',
      environmentPreset: 'dim_storage',
      sceneId: 'scene_occlusion_test',
    });
    renderAndSaveScenePng(manifest);

    // Ensure at least one object is marked occluded/invisible in test
    const crate = manifest.objects.find((o) => o.id === 'obj_crate_occluded_1');
    expect(crate).toBeDefined();
    if (crate) {
      crate.visible = false;
      crate.visibilityRatio = 0.08;
    }

    const tasks = generateTasksForScene(manifest, { includeAdversarialCandidates: true });
    const occludedCandidate = tasks.find((t) => t.ruleKey === 'adversarial_occluded_crate_count')!;
    expect(occludedCandidate).toBeDefined();

    const validated = validateBenchmarkTask(occludedCandidate, manifest, []);
    expect(validated.validationStatus).toBe('REJECTED');
    expect(validated.rejectionReason).toContain('Object Visibility Sufficiency');
  });

  it('prevents ground-truth leakage in model-facing payloads and ZIP exports', async () => {
    const manifest = generateSceneManifest({
      seed: 'leakage-check-seed',
      difficulty: 'MEDIUM',
      environmentPreset: 'daylight_bay',
      sceneId: 'scene_leakage_test',
    });
    renderAndSaveScenePng(manifest);

    const tasks = generateTasksForScene(manifest).map((t) =>
      validateBenchmarkTask(t, manifest, []),
    );
    const valid = tasks.filter((t) => t.validationStatus === 'VALID');
    expect(valid.length).toBeGreaterThan(0);

    for (const task of valid) {
      const modelPayload = buildModelFacingTask(task) as unknown as Record<string, unknown>;
      expect(modelPayload.expectedAnswer).toBeUndefined();
      expect(modelPayload.groundTruthObjectIds).toBeUndefined();
      expect(modelPayload.evidenceSummary).toBeUndefined();
      expect(modelPayload.validationStatus).toBeUndefined();
      expect(modelPayload.ruleKey).toBeUndefined();
    }

    const jsonl = buildModelInputJsonl(valid);
    expect(jsonl).not.toContain('expectedAnswer');
    expect(jsonl).not.toContain('groundTruthObjectIds');

    const zipBuf = await buildDatasetZipBuffer(valid, [manifest], 'v1.0.0-test');
    const zip = await JSZip.loadAsync(zipBuf);
    expect(zip.file('model_inputs/tasks.jsonl')).toBeTruthy();
    expect(zip.file('evaluator_only/ground_truth.jsonl')).toBeTruthy();
    expect(zip.file(`evaluator_only/scene_manifests/${manifest.sceneId}.json`)).toBeTruthy();
    const modelZipJsonl = await zip.file('model_inputs/tasks.jsonl')!.async('string');
    expect(modelZipJsonl).not.toContain('expectedAnswer');
  });

  it('normalizes and scores predictions deterministically with Wilson 95% confidence intervals', () => {
    const intScore = scorePrediction({
      rawResponse: 'There are **3** workers visible.',
      expectedAnswer: '3',
      answerFormat: 'integer',
      scoringMethod: 'exact_integer',
    });
    expect(intScore.normalizedPrediction).toBe('3');
    expect(intScore.isCorrect).toBe(true);
    expect(intScore.absoluteCountingError).toBe(0);

    const countErr = scorePrediction({
      rawResponse: '5',
      expectedAnswer: '3',
      answerFormat: 'integer',
      scoringMethod: 'exact_integer',
    });
    expect(countErr.isCorrect).toBe(false);
    expect(countErr.absoluteCountingError).toBe(2);

    const binaryOk = scorePrediction({
      rawResponse: 'Yes.',
      expectedAnswer: 'Yes',
      answerFormat: 'yes_no',
      scoringMethod: 'exact_binary',
    });
    expect(binaryOk.isCorrect).toBe(true);

    const ci = wilsonConfidenceInterval(8, 10);
    expect(ci.accuracy).toBe(80);
    expect(ci.ciLow).toBeGreaterThan(40);
    expect(ci.ciHigh).toBeLessThan(97);
  });

  it('evaluates isolated tasks through the Demo Baseline adapter without accessing ground truth', async () => {
    const adapter = getModelAdapter('demo-baseline-heuristic');
    expect(adapter).toBeDefined();
    expect(adapter?.isDemo).toBe(true);

    const manifest = generateSceneManifest({
      seed: 'adapter-test-seed',
      difficulty: 'EASY',
      sceneId: 'scene_adapter_test',
    });
    const rendered = renderAndSaveScenePng(manifest);
    const task = generateTasksForScene(manifest)[0];
    const modelFacing = buildModelFacingTask(task);

    const out = await adapter!.evaluate({
      task: modelFacing,
      imageBase64: rendered.pngBuffer.toString('base64'),
      mimeType: 'image/png',
    });
    expect(out.rawResponse.length).toBeGreaterThan(0);
    expect(out.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('enforces API security boundaries, path traversal protection, and never exposes secret keys', async () => {
    const statuses = listAdapterStatuses();
    expect(JSON.stringify(statuses)).not.toContain('AIza');
    expect(JSON.stringify(statuses)).not.toContain('sk-');

    const app = createServerApp();
    const server = app.listen(0);
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // Path traversal attempt must fail safely
      const travRes = await fetch(`${baseUrl}/api/images/..%2F..%2Fpackage.json.png`);
      expect(travRes.status).toBeGreaterThanOrEqual(400);

      // Invalid scene generation request rejected by Zod
      const badGen = await fetch(`${baseUrl}/api/scenes/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seed: '', difficulty: 'INVALID', count: 999 }),
      });
      expect(badGen.status).toBe(400);

      // Model-facing JSON export must not leak expectedAnswer
      const expRes = await fetch(`${baseUrl}/api/export?format=json&scope=model_inputs`);
      expect(expRes.status).toBe(200);
      const expText = await expRes.text();
      expect(expText).not.toContain('expectedAnswer');
      expect(expText).not.toContain('groundTruthObjectIds');
    } finally {
      server.closeAllConnections?.();
      server.close();
    }
  });
});
