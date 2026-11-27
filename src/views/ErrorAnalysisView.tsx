import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api';
import { CATEGORY_LABELS, type EvaluationRun, type FailureAnalysisSummary } from '../types';

export function ErrorAnalysisView() {
  const [runs, setRuns] = useState<EvaluationRun[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string>('ALL');
  const [analysis, setAnalysis] = useState<FailureAnalysisSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.getEvaluations().then(setRuns);
  }, []);

  useEffect(() => {
    setLoading(true);
    api
      .getAnalysis({ runId: selectedRunId })
      .then(setAnalysis)
      .finally(() => setLoading(false));
  }, [selectedRunId]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Model Failure & Error Analysis
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Diagnose counting error magnitude, PPE omissions, false hazard detections, spatial reasoning failures, and lighting sensitivity with explicit sample sizes.
          </p>
        </div>

        <select
          value={selectedRunId}
          onChange={(e) => setSelectedRunId(e.target.value)}
          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
        >
          <option value="ALL">All Evaluation Runs</option>
          {runs.map((r) => (
            <option key={r.runId} value={r.runId}>
              {r.modelName} ({r.completedTasks} tasks · {r.overallAccuracy}%)
            </option>
          ))}
        </select>
      </div>

      {loading && !analysis ? (
        <div className="h-64 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      ) : !analysis || analysis.totalPredictions === 0 ? (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
          No prediction records available yet. Complete an evaluation run to inspect failure modes.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">Total Errors / Sample Size</div>
              <div className="mt-1.5 text-2xl font-mono font-semibold tabular-nums">
                {analysis.totalErrors} / {analysis.totalPredictions}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">Counting MAE / Errors</div>
              <div className="mt-1.5 text-2xl font-mono font-semibold tabular-nums">
                {analysis.errorModes.meanAbsoluteCountingError ?? 'N/A'} · {analysis.errorModes.countingErrors} err
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">PPE & Spatial Failures</div>
              <div className="mt-1.5 text-2xl font-mono font-semibold tabular-nums">
                {analysis.errorModes.missedPpeViolations} PPE · {analysis.errorModes.spatialFailures} Spat.
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">Low-Light vs Normal Acc.</div>
              <div className="mt-1.5 text-2xl font-mono font-semibold tabular-nums">
                {analysis.errorModes.lowLightAccuracy !== null ? `${analysis.errorModes.lowLightAccuracy}%` : 'N/A'} /{' '}
                {analysis.errorModes.normalLightAccuracy !== null ? `${analysis.errorModes.normalLightAccuracy}%` : 'N/A'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-3">
                Accuracy by Visual Capability (with n & 95% CI)
              </h2>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={analysis.byCategory.map((c) => ({
                      name: CATEGORY_LABELS[c.category].replace('Reasoning', 'Reas.'),
                      accuracy: c.accuracy,
                      n: c.total,
                    }))}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="accuracy" name="Accuracy (%)" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-3">
                Performance by Lighting & Environment Preset
              </h2>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analysis.byLighting}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
                    <XAxis dataKey="lighting" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="accuracy" name="Accuracy (%)" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Concrete Failure Examples */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Incorrect Prediction Examples ({analysis.failureExamples.length} shown)
            </h2>
            {analysis.failureExamples.length === 0 ? (
              <p className="text-xs text-slate-500">Zero prediction errors in the selected scope.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {analysis.failureExamples.map((ex) => (
                  <div
                    key={ex.predictionId}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden"
                  >
                    <img
                      src={ex.imageUrl}
                      alt={ex.sceneId}
                      referrerPolicy="no-referrer"
                      className="aspect-video w-full object-cover bg-slate-900"
                    />
                    <div className="p-3.5 space-y-1.5 text-xs">
                      <div className="text-slate-500 dark:text-slate-400">
                        {ex.modelId} {ex.isDemo ? '(Demo)' : ''} · {CATEGORY_LABELS[ex.category]} · {ex.difficulty} · {ex.lighting}
                      </div>
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {ex.question}
                      </div>
                      <div className="font-mono text-[11px] flex flex-wrap gap-4 pt-1">
                        <span className="text-emerald-600 dark:text-emerald-400">
                          Reference: {ex.expectedAnswer}
                        </span>
                        <span className="text-rose-600 dark:text-rose-400">
                          Predicted: {ex.predictedAnswer || 'Invalid/Empty'}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
