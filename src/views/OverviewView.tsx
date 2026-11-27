import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Play, Plus } from 'lucide-react';
import { CATEGORY_LABELS, type OverviewData } from '../types';

interface OverviewViewProps {
  overview: OverviewData | null;
  loading: boolean;
  onNavigate: (tab: string) => void;
}

export function OverviewView({ overview, loading, onNavigate }: OverviewViewProps) {
  if (loading && !overview) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-24 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Unable to load benchmark overview.
        </p>
      </div>
    );
  }

  const kpis = [
    {
      label: 'Generated Scenes',
      value: String(overview.totalImages),
      sub: 'Deterministic PNGs',
    },
    {
      label: 'Validated Tasks',
      value: String(overview.validTasks),
      sub: `Of ${overview.totalTasks} candidates`,
    },
    {
      label: 'Rejected Tasks',
      value: String(overview.rejectedTasks),
      sub: 'Quality-gated out',
    },
    {
      label: 'Capability Categories',
      value: String(overview.categoriesCount),
      sub: 'A–G coverage',
    },
    {
      label: 'Evaluations Completed',
      value: String(overview.evaluationsCompleted),
      sub: `${overview.liveEvaluationsCompleted} live model runs`,
    },
    {
      label: 'Overall Accuracy',
      value: overview.overallAccuracy !== null ? `${overview.overallAccuracy}%` : 'Not run',
      sub:
        overview.overallCi !== null
          ? `${overview.accuracyIsDemoOnly ? 'Demo baseline' : 'Live'} · 95% CI [${overview.overallCi.low}%, ${overview.overallCi.high}%]`
          : 'Run an evaluation',
    },
  ];

  const difficultyChartData = overview.byDifficulty.map((d) => ({
    difficulty: d.difficulty,
    accuracy: d.accuracy,
    tasks: d.taskCount,
    evaluated: d.evaluatedCount,
  }));

  const categoryChartData = overview.byCategory.map((c) => ({
    name: CATEGORY_LABELS[c.category].replace('Reasoning', 'Reas.'),
    tasks: c.taskCount,
    accuracy: c.accuracy,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Benchmark Overview
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Synthetic warehouse safety scene inventory, independent validation throughput, and frontier model evaluation performance.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => onNavigate('generate')}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Generate Scenes
          </button>
          <button
            onClick={() => onNavigate('evaluate')}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4" />
            Run Evaluation
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4"
          >
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {kpi.label}
            </div>
            <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {kpi.value}
            </div>
            <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
              {kpi.sub}
            </div>
          </div>
        ))}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Accuracy & Task Volume by Difficulty
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {overview.evaluationsCompleted > 0
                  ? 'Evaluated accuracy (%) alongside validated task counts'
                  : 'Validated task counts per difficulty tier (run evaluation to populate accuracy)'}
              </p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={difficultyChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
                <XAxis dataKey="difficulty" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="accuracy" name="Accuracy (%)" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                <Bar dataKey="tasks" name="Valid Tasks" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Validated Tasks per Visual Capability
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Distribution across all 7 industrial inspection categories
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={categoryChartData} layout="vertical" margin={{ left: 28 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
                <XAxis type="number" tick={{ fontSize: 12 }} />
                <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="tasks" name="Valid Tasks" fill="#16a34a" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bottom Split: Recent Scenes & Latest Benchmark Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Recent Synthetic Scenes
            </h2>
            <button
              onClick={() => onNavigate('explorer')}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
            >
              Explore Dataset
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-4">
            {overview.recentScenes.map((scene) => (
              <button
                key={scene.sceneId}
                onClick={() => onNavigate('explorer')}
                className="text-left group rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden hover:border-indigo-500 transition-colors"
              >
                <img
                  src={scene.imageUrl}
                  alt={scene.sceneId}
                  referrerPolicy="no-referrer"
                  className="aspect-video w-full object-cover bg-slate-900"
                />
                <div className="p-2.5">
                  <div className="text-xs font-mono font-medium text-slate-900 dark:text-slate-100 truncate">
                    {scene.seed}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {scene.difficulty} · {scene.environmentPreset.replace(/_/g, ' ')}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Latest Benchmark Activity
            </h2>
            <button
              onClick={() => onNavigate('compare')}
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
            >
              Compare Models
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {overview.recentRuns.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                No model evaluation runs recorded yet.
              </p>
              <button
                onClick={() => onNavigate('evaluate')}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 transition-colors"
              >
                <Play className="w-4 h-4" />
                Start First Evaluation
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3 font-medium">Model</th>
                    <th className="py-2 px-3 font-medium text-right">Tasks</th>
                    <th className="py-2 px-3 font-medium text-right">Accuracy</th>
                    <th className="py-2 pl-3 font-medium text-right">Avg Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {overview.recentRuns.map((run) => (
                    <tr key={run.runId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {run.modelName}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {run.isDemo ? 'Demo Mode' : run.provider} · {new Date(run.createdAt).toLocaleDateString()}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {run.completedTasks}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                        {run.overallAccuracy}%
                      </td>
                      <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {run.avgLatencyMs} ms
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
