import type {
  BenchmarkCategory,
  BenchmarkTask,
  DifficultyLevel,
  EvaluationPrediction,
  EvaluationRun,
  FailureAnalysisSummary,
  ModelAdapterStatus,
  OverviewData,
  SceneManifest,
} from './types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`Unexpected response from ${url}`);
  }
  if (!res.ok) {
    const errObj = data as { error?: string } | null;
    throw new Error(errObj?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getOverview: () => requestJson<OverviewData>('/api/overview'),
  getScenes: () => requestJson<SceneManifest[]>('/api/scenes'),
  getScene: (sceneId: string) => requestJson<SceneManifest>(`/api/scenes/${encodeURIComponent(sceneId)}`),
  generateScenes: (payload: {
    seed: string;
    difficulty: DifficultyLevel;
    environmentPreset?: string;
    count: number;
    generateTasks: boolean;
    includeAdversarialCandidates: boolean;
  }) =>
    requestJson<{
      scenes: SceneManifest[];
      tasksGenerated: number;
      validTasks: number;
      rejectedTasks: number;
    }>('/api/scenes/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  getTasks: (params?: { category?: string; difficulty?: string; status?: string; sceneId?: string }) => {
    const qs = new URLSearchParams();
    if (params?.category) qs.set('category', params.category);
    if (params?.difficulty) qs.set('difficulty', params.difficulty);
    if (params?.status) qs.set('status', params.status);
    if (params?.sceneId) qs.set('sceneId', params.sceneId);
    const query = qs.toString();
    return requestJson<BenchmarkTask[]>(`/api/tasks${query ? `?${query}` : ''}`);
  },

  generateTasks: (payload: { sceneIds: string[]; includeAdversarialCandidates: boolean }) =>
    requestJson<{ total: number; valid: number; rejected: number; tasks: BenchmarkTask[] }>(
      '/api/tasks/generate',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    ),

  validateCustomTask: (payload: {
    sceneId: string;
    question: string;
    expectedAnswer: string;
    answerFormat: 'integer' | 'yes_no' | 'short_text' | 'evidence_list';
    ruleKey: string;
    groundTruthObjectIds: string[];
  }) =>
    requestJson<BenchmarkTask>('/api/tasks/validate-custom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  getModels: () => requestJson<ModelAdapterStatus[]>('/api/models'),
  getEvaluations: () => requestJson<EvaluationRun[]>('/api/evaluations'),
  getEvaluationDetails: (runId: string) =>
    requestJson<{ run: EvaluationRun; predictions: EvaluationPrediction[] }>(
      `/api/evaluations/${encodeURIComponent(runId)}`,
    ),
  runEvaluation: (payload: {
    modelIds: string[];
    categories: BenchmarkCategory[];
    difficulties: DifficultyLevel[];
    maxTasks: number;
  }) =>
    requestJson<{ runs: EvaluationRun[] }>('/api/evaluations/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  reviewPrediction: (
    predictionId: string,
    payload: { manualOverrideStatus: 'CORRECT' | 'INCORRECT' | null; manualReviewNote: string | null },
  ) =>
    requestJson<EvaluationPrediction>(`/api/predictions/${encodeURIComponent(predictionId)}/review`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  getAnalysis: (params?: { runId?: string; modelId?: string }) => {
    const qs = new URLSearchParams();
    if (params?.runId) qs.set('runId', params.runId);
    if (params?.modelId) qs.set('modelId', params.modelId);
    const query = qs.toString();
    return requestJson<FailureAnalysisSummary>(`/api/analysis${query ? `?${query}` : ''}`);
  },

  getReport: () =>
    requestJson<{
      generatedAt: string;
      datasetVersion: string;
      methodology: {
        domain: string;
        renderer: string;
        groundTruthPolicy: string;
        validationStages: number;
      };
      datasetStats: {
        totalScenes: number;
        totalTasks: number;
        validTasks: number;
        rejectedTasks: number;
        seeds: {
          sceneId: string;
          seed: string;
          difficulty: DifficultyLevel;
          environmentPreset: string;
          imageSha256: string;
        }[];
      };
      runs: EvaluationRun[];
      failureAnalysis: FailureAnalysisSummary;
      limitations: string[];
    }>('/api/report'),
};
