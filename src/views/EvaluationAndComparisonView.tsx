import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Play, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import {
  BENCHMARK_CATEGORIES,
  CATEGORY_LABELS,
  DIFFICULTY_LEVELS,
  type BenchmarkCategory,
  type DifficultyLevel,
  type EvaluationPrediction,
  type EvaluationRun,
  type ModelAdapterStatus,
} from '../types';

export function ModelEvaluationView({
  onRunCompleted,
}: {
  onRunCompleted: () => void;
}) {
  const [models, setModels] = useState<ModelAdapterStatus[]>([]);
  const [selectedModelIds, setSelectedModelIds] = useState<string[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<BenchmarkCategory[]>([
    ...BENCHMARK_CATEGORIES,
  ]);
  const [selectedDifficulties, setSelectedDifficulties] = useState<DifficultyLevel[]>([
    ...DIFFICULTY_LEVELS,
  ]);
  const [maxTasks, setMaxTasks] = useState(14);

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [latestRuns, setLatestRuns] = useState<EvaluationRun[]>([]);
  const [predictions, setPredictions] = useState<EvaluationPrediction[]>([]);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.getModels(), api.getEvaluations()]).then(([m, runs]) => {
      setModels(m);
      const configuredGemini = m.find((x) => x.id === 'gemini-4-hydrogen' && x.configured);
      if (configuredGemini) {
        setSelectedModelIds([configuredGemini.id]);
      } else {
        setSelectedModelIds(['demo-baseline-heuristic']);
      }
      setLatestRuns(runs);
      if (runs.length > 0) {
        setActiveRunId(runs[0].runId);
        api.getEvaluationDetails(runs[0].runId).then((d) => setPredictions(d.predictions));
      }
    });
  }, []);

  function toggleModel(id: string) {
    setSelectedModelIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function toggleCategory(cat: BenchmarkCategory) {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((x) => x !== cat) : [...prev, cat],
    );
  }

  function toggleDifficulty(diff: DifficultyLevel) {
    setSelectedDifficulties((prev) =>
      prev.includes(diff) ? prev.filter((x) => x !== diff) : [...prev, diff],
    );
  }

  async function handleStartEvaluation() {
    if (
      selectedModelIds.length === 0 ||
      selectedCategories.length === 0 ||
      selectedDifficulties.length === 0
    ) {
      setError('Select at least one model, one category, and one difficulty tier.');
      return;
    }
    setRunning(true);
    setError(null);
    try {
      const res = await api.runEvaluation({
        modelIds: selectedModelIds,
        categories: selectedCategories,
        difficulties: selectedDifficulties,
        maxTasks,
      });
      const updatedRuns = await api.getEvaluations();
      setLatestRuns(updatedRuns);
      if (res.runs.length > 0) {
        setActiveRunId(res.runs[0].runId);
        const detail = await api.getEvaluationDetails(res.runs[0].runId);
        setPredictions(detail.predictions);
      }
      onRunCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  async function selectRun(runId: string) {
    setActiveRunId(runId);
    const detail = await api.getEvaluationDetails(runId);
    setPredictions(detail.predictions);
  }

  async function handleManualReview(
    pred: EvaluationPrediction,
    override: 'CORRECT' | 'INCORRECT' | null,
  ) {
    const note =
      override !== null ? `Manually marked ${override} by researcher` : null;
    const updated = await api.reviewPrediction(pred.predictionId, {
      manualOverrideStatus: override,
      manualReviewNote: note,
    });
    setPredictions((prev) =>
      prev.map((p) => (p.predictionId === updated.predictionId ? updated : p)),
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Multimodal Model Evaluation
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Submit isolated visual tasks (rendered PNG + question + format rule only) to frontier multimodal adapters and score predictions deterministically.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2.5">
              1. Select Model Adapters
            </h2>
            <div className="space-y-2">
              {models.map((m) => (
                <label
                  key={m.id}
                  className={`flex items-start gap-3 rounded-lg border p-3 text-xs cursor-pointer transition-colors ${
                    !m.configured
                      ? 'border-slate-200 dark:border-slate-800 opacity-60'
                      : selectedModelIds.includes(m.id)
                        ? 'border-indigo-600 bg-indigo-50/40 dark:bg-indigo-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={!m.configured}
                    checked={selectedModelIds.includes(m.id)}
                    onChange={() => toggleModel(m.id)}
                    className="mt-0.5"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {m.name}
                      </span>
                      <span
                        className={`text-[11px] font-medium ${
                          m.isDemo
                            ? 'text-amber-600 dark:text-amber-400'
                            : m.configured
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-400'
                        }`}
                      >
                        {m.isDemo ? 'Demo Mode' : m.configured ? 'Configured' : 'Key Not Set'}
                      </span>
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                      {m.provider} · {m.description}
                    </div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
              2. Difficulty Tiers
            </h2>
            <div className="grid grid-cols-4 gap-2">
              {DIFFICULTY_LEVELS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => toggleDifficulty(d)}
                  className={`py-1.5 px-2 rounded-md text-xs font-medium border ${
                    selectedDifficulties.includes(d)
                      ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
              3. Capability Categories
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {BENCHMARK_CATEGORIES.map((c) => (
                <label key={c} className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedCategories.includes(c)}
                    onChange={() => toggleCategory(c)}
                  />
                  {CATEGORY_LABELS[c]}
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Tasks per Run (1–60)
            </label>
            <input
              type="number"
              min={1}
              max={60}
              value={maxTasks}
              onChange={(e) => setMaxTasks(Math.max(1, Math.min(60, Number(e.target.value) || 10)))}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm font-mono tabular-nums"
            />
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              Ground-truth isolation active: models receive only image bytes and question prompt.
            </span>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <button
            onClick={handleStartEvaluation}
            disabled={running}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors"
          >
            <Play className="w-4 h-4" />
            {running ? 'Evaluating Multimodal Tasks...' : 'Start Benchmark Evaluation'}
          </button>
        </div>

        {/* Right Column: Run History & Predictions Table */}
        <div className="lg:col-span-7 space-y-5">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Completed Evaluation Runs ({latestRuns.length})
            </h2>
            {latestRuns.length === 0 ? (
              <p className="text-xs text-slate-500">
                No runs completed yet. Select a configured model or Demo Baseline on the left to execute your first benchmark run.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500 dark:text-slate-400">
                      <th className="py-2 pr-3 font-medium">Model</th>
                      <th className="py-2 px-3 font-medium text-right">n</th>
                      <th className="py-2 px-3 font-medium text-right">Accuracy (95% CI)</th>
                      <th className="py-2 pl-3 font-medium text-right">Latency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {latestRuns.map((r) => (
                      <tr
                        key={r.runId}
                        onClick={() => selectRun(r.runId)}
                        className={`cursor-pointer ${
                          activeRunId === r.runId
                            ? 'bg-indigo-50/50 dark:bg-indigo-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                          {r.modelName}{' '}
                          <span className="text-slate-500 font-normal">
                            · {r.isDemo ? 'DEMO' : r.provider}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {r.completedTasks}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                          {r.overallAccuracy}% [{r.ciLow}%, {r.ciHigh}%]
                        </td>
                        <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-slate-500">
                          {r.avgLatencyMs} ms
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {predictions.length > 0 && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Prediction Inspector & Manual Review
                </h2>
                <span className="text-xs font-mono text-slate-500">
                  {predictions.length} predictions
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[480px] overflow-y-auto">
                {predictions.map((p) => {
                  const effectiveOk =
                    p.manualOverrideStatus === 'CORRECT'
                      ? true
                      : p.manualOverrideStatus === 'INCORRECT'
                        ? false
                        : p.isCorrect;

                  return (
                    <div key={p.predictionId} className="py-3 space-y-1.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">
                          {CATEGORY_LABELS[p.category]} · {p.difficulty} · {p.latencyMs} ms
                        </span>
                        <span
                          className={`font-semibold ${
                            effectiveOk
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {effectiveOk ? 'CORRECT' : 'INCORRECT'}
                          {p.manualOverrideStatus ? ' (Manual Override)' : ''}
                        </span>
                      </div>
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {p.question}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px]">
                        <div>
                          <span className="text-slate-500">Expected:</span>{' '}
                          <span className="text-slate-900 dark:text-slate-100">{p.expectedAnswer}</span>
                        </div>
                        <div>
                          <span className="text-slate-500">Model Output:</span>{' '}
                          <span className="text-slate-900 dark:text-slate-100">
                            {p.normalizedPrediction || p.rawResponse || p.errorMessage || 'Empty'}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        <span className="text-slate-400">Manual Review:</span>
                        <button
                          onClick={() => handleManualReview(p, 'CORRECT')}
                          className="text-emerald-600 dark:text-emerald-400 hover:underline"
                        >
                          Mark Correct
                        </button>
                        <button
                          onClick={() => handleManualReview(p, 'INCORRECT')}
                          className="text-rose-600 dark:text-rose-400 hover:underline"
                        >
                          Mark Incorrect
                        </button>
                        {p.manualOverrideStatus && (
                          <button
                            onClick={() => handleManualReview(p, null)}
                            className="text-slate-500 hover:underline"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function ModelComparisonView() {
  const [runs, setRuns] = useState<EvaluationRun[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .getEvaluations()
      .then(setRuns)
      .finally(() => setLoading(false));
  }, []);

  const chartData = runs.map((r) => ({
    name: `${r.modelName}${r.isDemo ? ' (Demo)' : ''}`,
    accuracy: r.overallAccuracy,
    invalidRate: r.invalidResponseRate,
    latency: r.avgLatencyMs,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Model Comparison Matrix
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Side-by-side accuracy, 95% Wilson confidence intervals, invalid response rates, latency, and estimated API cost across evaluated models.
        </p>
      </div>

      {loading ? (
        <div className="h-64 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      ) : runs.length === 0 ? (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
          Run at least one evaluation in the Model Evaluation tab to populate comparisons.
        </div>
      ) : (
        <>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-4">
              Overall Accuracy vs. Invalid Response Rate (%)
            </h2>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
                  <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="accuracy" name="Accuracy (%)" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                  <Bar
                    dataKey="invalidRate"
                    name="Invalid Rate (%)"
                    fill="#f43f5e"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Model & Provider</th>
                  <th className="py-2.5 px-3 font-medium text-right">Sample Size (n)</th>
                  <th className="py-2.5 px-3 font-medium text-right">Accuracy</th>
                  <th className="py-2.5 px-3 font-medium text-right">95% Wilson CI</th>
                  <th className="py-2.5 px-3 font-medium text-right">Invalid Rate</th>
                  <th className="py-2.5 px-3 font-medium text-right">Avg Latency</th>
                  <th className="py-2.5 pl-3 font-medium text-right">Est. Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {runs.map((r) => (
                  <tr key={r.runId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 pr-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {r.modelName}
                      </div>
                      <div className="text-xs text-slate-500">
                        {r.isDemo ? 'Demo Mode (Non-AI Baseline)' : r.provider} · {new Date(r.createdAt).toLocaleString()}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{r.completedTasks}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold">
                      {r.overallAccuracy}%
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      [{r.ciLow}%, {r.ciHigh}%]
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {r.invalidResponseRate}%
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {r.avgLatencyMs} ms
                    </td>
                    <td className="py-3 pl-3 text-right font-mono tabular-nums">
                      ${r.totalCostUsd.toFixed(5)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
