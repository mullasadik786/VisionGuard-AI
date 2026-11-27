import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  getModelAdapter,
  listAdapterStatuses,
} from './server/adapters/modelAdapters.ts';
import {
  getAllEvaluationRuns,
  getAllScenes,
  getAllTasks,
  getEvaluationPredictions,
  getSceneById,
  insertEvaluationPrediction,
  insertEvaluationRun,
  insertScene,
  insertTask,
  seedInitialBenchmarkDataIfEmpty,
  updatePredictionManualReview,
} from './server/db.ts';
import {
  buildDatasetZipBuffer,
  buildEvaluatorGroundTruthJsonl,
  buildModelInputJsonl,
  buildTasksCsv,
} from './server/exporter.ts';
import { generateSceneManifest } from './server/sceneGenerator.ts';
import { getSafeSceneImagePath, renderAndSaveScenePng } from './server/sceneRenderer.ts';
import {
  computeFailureAnalysis,
  effectiveIsCorrect,
  scorePrediction,
  wilsonConfidenceInterval,
} from './server/scoring.ts';
import { generateTasksForScene } from './server/taskGenerator.ts';
import {
  BENCHMARK_CATEGORIES,
  DIFFICULTY_LEVELS,
  ENVIRONMENT_PRESETS,
  type BenchmarkCategory,
  type BenchmarkTask,
  type DifficultyLevel,
  type EvaluationPrediction,
  type EvaluationRun,
} from './server/types.ts';
import { buildModelFacingTask, validateBenchmarkTask } from './server/validator.ts';

// Seed deterministic benchmark scenes & tasks on boot
seedInitialBenchmarkDataIfEmpty();

// Simple in-memory rate limiter per IP for generation/evaluation endpoints
const rateBuckets = new Map<string, { tokens: number; lastRefill: number }>();
function checkRateLimit(ip: string, cost = 1, maxTokens = 30): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(ip) || { tokens: maxTokens, lastRefill: now };
  const elapsedSec = (now - bucket.lastRefill) / 1000;
  bucket.tokens = Math.min(maxTokens, bucket.tokens + elapsedSec * 0.5);
  bucket.lastRefill = now;
  if (bucket.tokens < cost) {
    rateBuckets.set(ip, bucket);
    return false;
  }
  bucket.tokens -= cost;
  rateBuckets.set(ip, bucket);
  return true;
}

export function createServerApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  // Safe image serving with strict path traversal protection
  app.get('/api/images/:filename', (req, res) => {
    const filename = req.params.filename;
    if (!filename.endsWith('.png')) {
      res.status(400).json({ error: 'Only PNG scene images are supported.' });
      return;
    }
    const sceneId = filename.slice(0, -4);
    const resolved = getSafeSceneImagePath(sceneId);
    if (!resolved) {
      res.status(404).json({ error: 'Scene image not found.' });
      return;
    }
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(resolved);
  });

  app.get('/api/overview', (_req, res) => {
    const scenes = getAllScenes();
    const tasks = getAllTasks();
    const validTasks = tasks.filter((t) => t.validationStatus === 'VALID');
    const rejectedTasks = tasks.filter((t) => t.validationStatus === 'REJECTED');
    const runs = getAllEvaluationRuns();
    const predictions = getEvaluationPredictions();

    const liveRuns = runs.filter((r) => !r.isDemo && r.status === 'COMPLETED');
    const livePreds = predictions.filter((p) => !p.isDemo);
    const allCompletedPreds = livePreds.length > 0 ? livePreds : predictions;
    const correctCount = allCompletedPreds.filter(effectiveIsCorrect).length;
    const overallCi = wilsonConfidenceInterval(correctCount, allCompletedPreds.length);

    const byDifficulty = DIFFICULTY_LEVELS.map((diff) => {
      const sub = allCompletedPreds.filter((p) => p.difficulty === diff);
      const ok = sub.filter(effectiveIsCorrect).length;
      const ci = wilsonConfidenceInterval(ok, sub.length);
      return {
        difficulty: diff,
        taskCount: validTasks.filter((t) => t.difficulty === diff).length,
        evaluatedCount: sub.length,
        accuracy: ci.accuracy,
        ciLow: ci.ciLow,
        ciHigh: ci.ciHigh,
      };
    });

    const byCategory = BENCHMARK_CATEGORIES.map((cat) => {
      const sub = allCompletedPreds.filter((p) => p.category === cat);
      const ok = sub.filter(effectiveIsCorrect).length;
      const ci = wilsonConfidenceInterval(ok, sub.length);
      return {
        category: cat,
        taskCount: validTasks.filter((t) => t.category === cat).length,
        evaluatedCount: sub.length,
        accuracy: ci.accuracy,
      };
    });

    res.json({
      totalImages: scenes.length,
      totalTasks: tasks.length,
      validTasks: validTasks.length,
      rejectedTasks: rejectedTasks.length,
      categoriesCount: BENCHMARK_CATEGORIES.length,
      evaluationsCompleted: runs.filter((r) => r.status === 'COMPLETED').length,
      liveEvaluationsCompleted: liveRuns.length,
      overallAccuracy: allCompletedPreds.length > 0 ? overallCi.accuracy : null,
      overallCi: allCompletedPreds.length > 0 ? { low: overallCi.ciLow, high: overallCi.ciHigh } : null,
      accuracyIsDemoOnly: livePreds.length === 0 && predictions.length > 0,
      byDifficulty,
      byCategory,
      recentRuns: runs.slice(0, 5),
      recentScenes: scenes.slice(0, 4).map((s) => ({
        sceneId: s.sceneId,
        seed: s.seed,
        difficulty: s.difficulty,
        environmentPreset: s.environmentPreset,
        imageUrl: `/api/images/${s.sceneId}.png`,
        objectCount: s.objects.length,
        createdAt: s.createdAt,
      })),
    });
  });

  app.get('/api/scenes', (_req, res) => {
    const scenes = getAllScenes();
    res.json(
      scenes.map((s) => ({
        ...s,
        imageUrl: `/api/images/${s.sceneId}.png`,
      })),
    );
  });

  app.get('/api/scenes/:sceneId', (req, res) => {
    const scene = getSceneById(req.params.sceneId);
    if (!scene) {
      res.status(404).json({ error: 'Scene not found.' });
      return;
    }
    res.json({
      ...scene,
      imageUrl: `/api/images/${scene.sceneId}.png`,
    });
  });

  const generateSceneSchema = z.object({
    seed: z.string().min(1).max(64),
    difficulty: z.enum(DIFFICULTY_LEVELS),
    environmentPreset: z.enum(ENVIRONMENT_PRESETS).optional(),
    count: z.number().int().min(1).max(8).default(1),
    generateTasks: z.boolean().default(true),
    includeAdversarialCandidates: z.boolean().default(false),
  });

  app.post('/api/scenes/generate', (req, res) => {
    if (!checkRateLimit(req.ip || 'local', 2)) {
      res.status(429).json({ error: 'Rate limit exceeded. Please wait before generating more scenes.' });
      return;
    }
    const parsed = generateSceneSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid scene generation parameters.', details: parsed.error.flatten() });
      return;
    }

    const { seed, difficulty, environmentPreset, count, generateTasks, includeAdversarialCandidates } =
      parsed.data;
    const existingTasks = getAllTasks();
    const createdScenes = [];
    const createdTasks: BenchmarkTask[] = [];

    for (let i = 0; i < count; i++) {
      const iterSeed = count === 1 ? seed : `${seed}-${i + 1}`;
      const manifest = generateSceneManifest({
        seed: iterSeed,
        difficulty,
        environmentPreset,
      });
      renderAndSaveScenePng(manifest);
      insertScene(manifest);
      createdScenes.push({
        ...manifest,
        imageUrl: `/api/images/${manifest.sceneId}.png`,
      });

      if (generateTasks) {
        const rawTasks = generateTasksForScene(manifest, { includeAdversarialCandidates });
        for (const rt of rawTasks) {
          const validated = validateBenchmarkTask(rt, manifest, [...existingTasks, ...createdTasks]);
          createdTasks.push(validated);
          insertTask(validated);
        }
      }
    }

    res.status(201).json({
      scenes: createdScenes,
      tasksGenerated: createdTasks.length,
      validTasks: createdTasks.filter((t) => t.validationStatus === 'VALID').length,
      rejectedTasks: createdTasks.filter((t) => t.validationStatus === 'REJECTED').length,
    });
  });

  app.get('/api/tasks', (req, res) => {
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const difficulty = typeof req.query.difficulty === 'string' ? req.query.difficulty : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const sceneId = typeof req.query.sceneId === 'string' ? req.query.sceneId : undefined;
    res.json(getAllTasks({ category, difficulty, status, sceneId }));
  });

  const generateTasksSchema = z.object({
    sceneIds: z.array(z.string().min(1)).min(1).max(30),
    includeAdversarialCandidates: z.boolean().default(false),
  });

  app.post('/api/tasks/generate', (req, res) => {
    const parsed = generateTasksSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid task generation request.' });
      return;
    }

    const existingTasks = getAllTasks();
    const generated: BenchmarkTask[] = [];

    for (const sid of parsed.data.sceneIds) {
      const manifest = getSceneById(sid);
      if (!manifest) continue;
      const rawTasks = generateTasksForScene(manifest, {
        includeAdversarialCandidates: parsed.data.includeAdversarialCandidates,
      });
      for (const rt of rawTasks) {
        const validated = validateBenchmarkTask(rt, manifest, [...existingTasks, ...generated]);
        generated.push(validated);
        insertTask(validated);
      }
    }

    res.status(201).json({
      total: generated.length,
      valid: generated.filter((t) => t.validationStatus === 'VALID').length,
      rejected: generated.filter((t) => t.validationStatus === 'REJECTED').length,
      tasks: generated,
    });
  });

  const validateCustomSchema = z.object({
    sceneId: z.string().min(1),
    question: z.string().min(5).max(300),
    expectedAnswer: z.string().min(1).max(200),
    answerFormat: z.enum(['integer', 'yes_no', 'short_text', 'evidence_list']),
    ruleKey: z.string().min(1),
    groundTruthObjectIds: z.array(z.string()).min(1),
  });

  app.post('/api/tasks/validate-custom', (req, res) => {
    const parsed = validateCustomSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid custom task candidate.' });
      return;
    }
    const manifest = getSceneById(parsed.data.sceneId);
    if (!manifest) {
      res.status(404).json({ error: 'Target scene not found.' });
      return;
    }

    const candidate: BenchmarkTask = {
      taskId: `candidate_${crypto.randomBytes(4).toString('hex')}`,
      sceneId: manifest.sceneId,
      imageUrl: `/api/images/${manifest.sceneId}.png`,
      category: 'OBJECT_COUNTING',
      difficulty: manifest.difficulty,
      question: parsed.data.question,
      expectedAnswer: parsed.data.expectedAnswer,
      answerFormat: parsed.data.answerFormat,
      groundTruthObjectIds: parsed.data.groundTruthObjectIds,
      evidenceSummary: 'Custom validator probe candidate',
      validationStatus: 'VALID',
      rejectionReason: null,
      validationChecks: [],
      scoringMethod:
        parsed.data.answerFormat === 'integer'
          ? 'exact_integer'
          : parsed.data.answerFormat === 'yes_no'
            ? 'exact_binary'
            : 'normalized_text',
      ruleKey: parsed.data.ruleKey,
      createdAt: new Date().toISOString(),
    };

    const result = validateBenchmarkTask(candidate, manifest, getAllTasks({ sceneId: manifest.sceneId }));
    res.json(result);
  });

  app.get('/api/models', (_req, res) => {
    res.json(listAdapterStatuses());
  });

  app.get('/api/evaluations', (_req, res) => {
    res.json(getAllEvaluationRuns());
  });

  app.get('/api/evaluations/:runId', (req, res) => {
    const runs = getAllEvaluationRuns();
    const run = runs.find((r) => r.runId === req.params.runId);
    if (!run) {
      res.status(404).json({ error: 'Evaluation run not found.' });
      return;
    }
    const predictions = getEvaluationPredictions(run.runId);
    res.json({ run, predictions });
  });

  const runEvalSchema = z.object({
    modelIds: z.array(z.string().min(1)).min(1).max(6),
    categories: z.array(z.enum(BENCHMARK_CATEGORIES)).min(1),
    difficulties: z.array(z.enum(DIFFICULTY_LEVELS)).min(1),
    maxTasks: z.number().int().min(1).max(60).default(16),
  });

  app.post('/api/evaluations/run', async (req, res) => {
    if (!checkRateLimit(req.ip || 'local', 4)) {
      res.status(429).json({ error: 'Rate limit exceeded for model evaluation runs.' });
      return;
    }
    const parsed = runEvalSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid evaluation configuration.', details: parsed.error.flatten() });
      return;
    }

    const { modelIds, categories, difficulties, maxTasks } = parsed.data;
    const validTasks = getAllTasks({ status: 'VALID' })
      .filter((t) => categories.includes(t.category) && difficulties.includes(t.difficulty))
      .slice(0, maxTasks);

    if (validTasks.length === 0) {
      res.status(400).json({ error: 'No validated benchmark tasks match the selected categories and difficulties.' });
      return;
    }

    // Verify requested adapters exist and are configured
    for (const mid of modelIds) {
      const adapter = getModelAdapter(mid);
      if (!adapter) {
        res.status(400).json({ error: `Unknown model adapter: ${mid}` });
        return;
      }
      if (!adapter.isConfigured()) {
        res.status(400).json({
          error: `${adapter.name} requires server-side credentials (${adapter.provider}) that are not configured in Settings > Secrets. Select a configured model or Demo Baseline.`,
        });
        return;
      }
    }

    const runsOutput: EvaluationRun[] = [];

    for (const mid of modelIds) {
      const adapter = getModelAdapter(mid)!;
      const runId = `run_${adapter.id.replace(/[^a-z0-9]/gi, '_')}_${Date.now().toString(36)}`;
      const predictions: EvaluationPrediction[] = [];

      for (const task of validTasks) {
        const imgPath = getSafeSceneImagePath(task.sceneId);
        if (!imgPath) continue;
        const imageBase64 = fs.readFileSync(imgPath).toString('base64');

        // STRICT ISOLATION: Model receives ONLY the rendered image + sanitized question + format instruction
        const modelFacingTask = buildModelFacingTask(task);

        let rawResponse = '';
        let latencyMs = 0;
        let estimatedCostUsd: number | null = null;
        let errorMessage: string | null = null;

        try {
          const out = await adapter.evaluate({
            task: modelFacingTask,
            imageBase64,
            mimeType: 'image/png',
          });
          rawResponse = out.rawResponse;
          latencyMs = out.latencyMs;
          estimatedCostUsd = out.estimatedCostUsd;
        } catch (err) {
          errorMessage = err instanceof Error ? err.message : String(err);
          // Propagate fatal auth/quota/model errors clearly
          if (
            errorMessage.includes('API_KEY_INVALID') ||
            errorMessage.includes('PERMISSION_DENIED') ||
            errorMessage.includes('403')
          ) {
            res.status(403).json({
              error: `Provider authorization failed for ${adapter.name}: ${errorMessage}. Please verify the API key in Settings > Secrets.`,
            });
            return;
          }
        }

        const scored = errorMessage
          ? {
              normalizedPrediction: '',
              isCorrect: false,
              isInvalidResponse: true,
              handledUncertainty: false,
              absoluteCountingError: null,
            }
          : scorePrediction({
              rawResponse,
              expectedAnswer: task.expectedAnswer,
              answerFormat: task.answerFormat,
              scoringMethod: task.scoringMethod,
            });

        const pred: EvaluationPrediction = {
          predictionId: `pred_${crypto.randomBytes(5).toString('hex')}`,
          runId,
          taskId: task.taskId,
          sceneId: task.sceneId,
          modelId: adapter.id,
          provider: adapter.provider,
          isDemo: adapter.isDemo,
          category: task.category,
          difficulty: task.difficulty,
          question: task.question,
          expectedAnswer: task.expectedAnswer,
          rawResponse,
          normalizedPrediction: scored.normalizedPrediction,
          isCorrect: scored.isCorrect,
          isInvalidResponse: scored.isInvalidResponse,
          handledUncertainty: scored.handledUncertainty,
          absoluteCountingError: scored.absoluteCountingError,
          latencyMs,
          estimatedCostUsd,
          manualOverrideStatus: null,
          manualReviewNote: null,
          errorMessage,
          createdAt: new Date().toISOString(),
        };
        predictions.push(pred);
      }

      const correctCount = predictions.filter((p) => p.isCorrect).length;
      const ci = wilsonConfidenceInterval(correctCount, predictions.length);
      const avgLatency =
        predictions.length > 0
          ? Math.round(predictions.reduce((a, b) => a + b.latencyMs, 0) / predictions.length)
          : 0;
      const totalCost = Number(
        predictions.reduce((a, b) => a + (b.estimatedCostUsd || 0), 0).toFixed(6),
      );
      const invalidRate =
        predictions.length > 0
          ? Number(
              (
                (predictions.filter((p) => p.isInvalidResponse).length / predictions.length) *
                100
              ).toFixed(1),
            )
          : 0;

      const run: EvaluationRun = {
        runId,
        datasetVersion: 'v1.0.0',
        modelId: adapter.id,
        modelName: adapter.name,
        provider: adapter.provider,
        isDemo: adapter.isDemo,
        categories: categories as BenchmarkCategory[],
        difficulties: difficulties as DifficultyLevel[],
        status: 'COMPLETED',
        totalTasks: predictions.length,
        completedTasks: predictions.length,
        overallAccuracy: ci.accuracy,
        ciLow: ci.ciLow,
        ciHigh: ci.ciHigh,
        avgLatencyMs: avgLatency,
        totalCostUsd: totalCost,
        invalidResponseRate: invalidRate,
        createdAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
      };

      insertEvaluationRun(run);
      for (const pred of predictions) {
        insertEvaluationPrediction(pred);
      }
      runsOutput.push(run);
    }

    res.status(201).json({ runs: runsOutput });
  });

  const reviewSchema = z.object({
    manualOverrideStatus: z.enum(['CORRECT', 'INCORRECT']).nullable(),
    manualReviewNote: z.string().max(400).nullable(),
  });

  app.patch('/api/predictions/:predictionId/review', (req, res) => {
    const parsed = reviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid manual review update.' });
      return;
    }
    const updated = updatePredictionManualReview(
      req.params.predictionId,
      parsed.data.manualOverrideStatus,
      parsed.data.manualReviewNote,
    );
    if (!updated) {
      res.status(404).json({ error: 'Prediction record not found.' });
      return;
    }
    res.json(updated);
  });

  app.get('/api/analysis', (req, res) => {
    const runId = typeof req.query.runId === 'string' && req.query.runId !== 'ALL' ? req.query.runId : undefined;
    const modelId = typeof req.query.modelId === 'string' && req.query.modelId !== 'ALL' ? req.query.modelId : undefined;
    let preds = getEvaluationPredictions(runId);
    if (modelId) {
      preds = preds.filter((p) => p.modelId === modelId);
    }
    const scenes = getAllScenes();
    const map = new Map(scenes.map((s) => [s.sceneId, s]));
    res.json(computeFailureAnalysis(preds, map));
  });

  app.get('/api/export', async (req, res) => {
    const format = typeof req.query.format === 'string' ? req.query.format : 'json';
    const scope = typeof req.query.scope === 'string' ? req.query.scope : 'model_inputs';
    const tasks = getAllTasks();
    const validTasks = tasks.filter((t) => t.validationStatus === 'VALID');
    const scenes = getAllScenes();

    if (format === 'zip') {
      const buf = await buildDatasetZipBuffer(tasks, scenes, 'v1.0.0');
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="visionguard_benchmark_v1.zip"');
      res.send(buf);
      return;
    }

    if (format === 'jsonl') {
      const content =
        scope === 'evaluator_only'
          ? buildEvaluatorGroundTruthJsonl(validTasks)
          : buildModelInputJsonl(validTasks);
      res.setHeader('Content-Type', 'application/x-ndjson');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="visionguard_${scope}.jsonl"`,
      );
      res.send(content);
      return;
    }

    if (format === 'csv') {
      const content = buildTasksCsv(validTasks, scope === 'evaluator_only');
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="visionguard_${scope}.csv"`,
      );
      res.send(content);
      return;
    }

    // Default JSON (sanitized model inputs unless evaluator_only explicitly requested)
    if (scope === 'evaluator_only') {
      res.json({
        datasetVersion: 'v1.0.0',
        scope: 'evaluator_only',
        tasks: validTasks,
      });
    } else {
      res.json({
        datasetVersion: 'v1.0.0',
        scope: 'model_inputs',
        tasks: validTasks.map(buildModelFacingTask),
      });
    }
  });

  app.get('/api/report', (_req, res) => {
    const scenes = getAllScenes();
    const tasks = getAllTasks();
    const validTasks = tasks.filter((t) => t.validationStatus === 'VALID');
    const rejectedTasks = tasks.filter((t) => t.validationStatus === 'REJECTED');
    const runs = getAllEvaluationRuns();
    const preds = getEvaluationPredictions();
    const sceneMap = new Map(scenes.map((s) => [s.sceneId, s]));
    const failureAnalysis = computeFailureAnalysis(preds, sceneMap);

    res.json({
      generatedAt: new Date().toISOString(),
      datasetVersion: 'v1.0.0',
      methodology: {
        domain: 'Synthetic Industrial & Warehouse Workplace Safety',
        renderer: 'Procedural 2.5D Perspective SVG-to-PNG Engine (@resvg/resvg-js) with deterministic seeds',
        groundTruthPolicy:
          'Independent deterministic derivation directly from structured scene manifests; evaluated models never generate reference labels and never receive manifests or hidden answers.',
        validationStages: 10,
      },
      datasetStats: {
        totalScenes: scenes.length,
        totalTasks: tasks.length,
        validTasks: validTasks.length,
        rejectedTasks: rejectedTasks.length,
        seeds: scenes.map((s) => ({
          sceneId: s.sceneId,
          seed: s.seed,
          difficulty: s.difficulty,
          environmentPreset: s.environmentPreset,
          imageSha256: s.imageSha256,
        })),
      },
      runs,
      failureAnalysis,
      limitations: [
        'Synthetic scenes use deterministic 2.5D vector-to-raster geometry rather than real-world photographic sensors, motion blur, or complex fabric deformation.',
        'High accuracy on synthetic benchmark tasks demonstrates capability under controlled visual variations and does not constitute certification for real-world industrial safety deployment.',
        'Small sample sizes carry wider 95% Wilson confidence intervals; evaluate across all difficulty tiers before drawing capability conclusions.',
      ],
    });
  });

  return app;
}

// Start server when run directly (not inside Vitest unit tests)
if (!process.env.VITEST) {
  const PORT = 3000;
  const app = createServerApp();

  async function start() {
    if (process.env.NODE_ENV !== 'production') {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      app.use(express.static(distDir));
      app.get('/{*splat}', (_req, res) => {
        res.sendFile(path.resolve(distDir, 'index.html'));
      });
    }

    app.listen(PORT, '0.0.0.0', () => {
      console.log(`VisionGuard AI server listening on http://localhost:${PORT}`);
    });
  }

  start().catch((err) => {
    console.error('Failed to start VisionGuard AI server:', err);
    process.exit(1);
  });
}
