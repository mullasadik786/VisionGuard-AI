import { useEffect, useState } from 'react';
import { Download, Eye, EyeOff } from 'lucide-react';
import { api } from '../api';
import { SceneAnnotator } from '../components/SceneAnnotator';
import {
  BENCHMARK_CATEGORIES,
  CATEGORY_LABELS,
  DIFFICULTY_LEVELS,
  type BenchmarkTask,
  type SceneManifest,
} from '../types';

export function ExplorerView() {
  const [scenes, setScenes] = useState<SceneManifest[]>([]);
  const [tasks, setTasks] = useState<BenchmarkTask[]>([]);
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [difficultyFilter, setDifficultyFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('VALID');
  const [showBoxes, setShowBoxes] = useState(true);
  const [highlightedTask, setHighlightedTask] = useState<BenchmarkTask | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const [s, t] = await Promise.all([api.getScenes(), api.getTasks()]);
        if (!active) return;
        setScenes(s);
        setTasks(t);
        if (s.length > 0 && !selectedSceneId) {
          setSelectedSceneId(s[0].sceneId);
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const filteredScenes = scenes.filter(
    (s) => difficultyFilter === 'ALL' || s.difficulty === difficultyFilter,
  );

  const activeScene =
    scenes.find((s) => s.sceneId === selectedSceneId) || filteredScenes[0] || null;

  const sceneTasks = tasks.filter((t) => {
    if (activeScene && t.sceneId !== activeScene.sceneId) return false;
    if (categoryFilter !== 'ALL' && t.category !== categoryFilter) return false;
    if (difficultyFilter !== 'ALL' && t.difficulty !== difficultyFilter) return false;
    if (statusFilter !== 'ALL' && t.validationStatus !== statusFilter) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Dataset Explorer
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Inspect generated warehouse scenes, object bounding boxes, occlusion ratios, and validated question-answer pairs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/export?format=json&scope=model_inputs"
            download="visionguard_model_inputs.json"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Model Input JSON
          </a>
          <a
            href="/api/export?format=jsonl&scope=model_inputs"
            download="visionguard_model_inputs.jsonl"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            JSONL
          </a>
          <a
            href="/api/export?format=csv&scope=model_inputs"
            download="visionguard_model_inputs.csv"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </a>
          <a
            href="/api/export?format=zip"
            download="visionguard_benchmark_v1.zip"
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-700 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Full Benchmark ZIP
          </a>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
        <select
          value={difficultyFilter}
          onChange={(e) => setDifficultyFilter(e.target.value)}
          className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-800 dark:text-slate-200"
        >
          <option value="ALL">All Difficulties</option>
          {DIFFICULTY_LEVELS.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-800 dark:text-slate-200"
        >
          <option value="ALL">All Categories</option>
          {BENCHMARK_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABELS[c]}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
          {(['VALID', 'REJECTED', 'ALL'] as const).map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                statusFilter === st
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <span className="ml-auto text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
          {filteredScenes.length} scenes · {sceneTasks.length} tasks shown
        </span>
      </div>

      {loading ? (
        <div className="h-96 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Scene List */}
          <div className="lg:col-span-4 space-y-2 max-h-[680px] overflow-y-auto pr-1">
            {filteredScenes.map((scene) => {
              const selected = activeScene?.sceneId === scene.sceneId;
              return (
                <button
                  key={scene.sceneId}
                  onClick={() => {
                    setSelectedSceneId(scene.sceneId);
                    setHighlightedTask(null);
                  }}
                  className={`w-full flex items-center gap-3 p-2.5 rounded-lg border text-left transition-colors ${
                    selected
                      ? 'border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/30'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <img
                    src={scene.imageUrl}
                    alt={scene.sceneId}
                    referrerPolicy="no-referrer"
                    className="w-24 aspect-video rounded object-cover bg-slate-900 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {scene.seed}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {scene.difficulty} · {scene.environmentPreset.replace(/_/g, ' ')}
                    </div>
                    <div className="mt-0.5 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {scene.objects.length} objects
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Inspection Viewport */}
          <div className="lg:col-span-8 space-y-5">
            {activeScene && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {activeScene.sceneId}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Seed: {activeScene.seed} · SHA-256: {activeScene.imageSha256.slice(0, 12)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {highlightedTask && (
                      <button
                        onClick={() => setHighlightedTask(null)}
                        className="rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs text-slate-700 dark:text-slate-300"
                      >
                        Clear Evidence Focus
                      </button>
                    )}
                    <button
                      onClick={() => setShowBoxes((v) => !v)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
                    >
                      {showBoxes ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      {showBoxes ? 'Hide Annotations' : 'Show Annotations'}
                    </button>
                  </div>
                </div>

                <SceneAnnotator
                  scene={activeScene}
                  showBoxes={showBoxes}
                  highlightObjectIds={highlightedTask?.groundTruthObjectIds}
                />

                <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                    Benchmark Tasks for Scene ({sceneTasks.length})
                  </h3>
                  {sceneTasks.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      No tasks match the active filter for this scene.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {sceneTasks.map((t) => (
                        <div key={t.taskId} className="py-3 flex flex-col gap-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span>
                              {CATEGORY_LABELS[t.category]} · {t.difficulty} ·{' '}
                              <span
                                className={
                                  t.validationStatus === 'VALID'
                                    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                    : 'text-rose-600 dark:text-rose-400 font-medium'
                                }
                              >
                                {t.validationStatus}
                              </span>
                            </span>
                            <button
                              onClick={() => {
                                setShowBoxes(true);
                                setHighlightedTask(t);
                              }}
                              className="text-indigo-600 dark:text-indigo-400 font-medium hover:underline"
                            >
                              Highlight Evidence ({t.groundTruthObjectIds.length})
                            </button>
                          </div>
                          <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            {t.question}
                          </div>
                          <div className="text-xs text-slate-600 dark:text-slate-400">
                            Reference Answer:{' '}
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              {t.expectedAnswer}
                            </span>{' '}
                            · {t.evidenceSummary}
                          </div>
                          {t.rejectionReason && (
                            <div className="text-xs text-rose-600 dark:text-rose-400">
                              Rejection Reason: {t.rejectionReason}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
