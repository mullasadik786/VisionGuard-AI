import { useEffect, useState } from 'react';
import { CheckCircle2, Play, ShieldAlert, XCircle } from 'lucide-react';
import { api } from '../api';
import {
  BENCHMARK_CATEGORIES,
  CATEGORY_LABELS,
  type BenchmarkTask,
  type SceneManifest,
} from '../types';

export function QuestionGeneratorView({ onUpdated }: { onUpdated: () => void }) {
  const [scenes, setScenes] = useState<SceneManifest[]>([]);
  const [tasks, setTasks] = useState<BenchmarkTask[]>([]);
  const [selectedSceneIds, setSelectedSceneIds] = useState<string[]>([]);
  const [includeAdversarial, setIncludeAdversarial] = useState(true);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.getScenes(), api.getTasks()]).then(([s, t]) => {
      setScenes(s);
      setTasks(t);
      if (s.length > 0) {
        setSelectedSceneIds(s.slice(0, 2).map((x) => x.sceneId));
      }
    });
  }, []);

  function toggleScene(id: string) {
    setSelectedSceneIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  async function handleGenerate() {
    if (selectedSceneIds.length === 0) return;
    setRunning(true);
    setMessage(null);
    try {
      const res = await api.generateTasks({
        sceneIds: selectedSceneIds,
        includeAdversarialCandidates: includeAdversarial,
      });
      setMessage(
        `Processed ${res.total} candidate tasks: ${res.valid} valid, ${res.rejected} rejected by quality gate.`,
      );
      const fresh = await api.getTasks();
      setTasks(fresh);
      onUpdated();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Visual Question & Ground Truth Generator
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Synthesize deterministic visual-understanding tasks across all 7 capability categories directly from scene manifests—completely independent of evaluated models.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Target Scenes ({selectedSceneIds.length} selected)
          </h2>

          <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
            {scenes.map((s) => (
              <label
                key={s.sceneId}
                className="flex items-center gap-3 px-3 py-2 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
              >
                <input
                  type="checkbox"
                  checked={selectedSceneIds.includes(s.sceneId)}
                  onChange={() => toggleScene(s.sceneId)}
                />
                <span className="font-mono font-medium text-slate-900 dark:text-slate-100 truncate">
                  {s.seed}
                </span>
                <span className="ml-auto text-slate-500 dark:text-slate-400">
                  {s.difficulty}
                </span>
              </label>
            ))}
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeAdversarial}
              onChange={(e) => setIncludeAdversarial(e.target.checked)}
            />
            Include occluded-object adversarial probe to test rejection gate
          </label>

          {message && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 text-xs text-slate-700 dark:text-slate-300">
              {message}
            </div>
          )}

          <button
            onClick={handleGenerate}
            disabled={running || selectedSceneIds.length === 0}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors"
          >
            <Play className="w-4 h-4" />
            {running ? 'Generating & Validating...' : 'Generate Tasks from Manifests'}
          </button>
        </div>

        <div className="lg:col-span-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Generated Task Bank ({tasks.length})
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {BENCHMARK_CATEGORIES.length} capability categories
            </span>
          </div>
          <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-3 font-medium">Category & Scene</th>
                  <th className="py-2 px-3 font-medium">Question</th>
                  <th className="py-2 px-3 font-medium">Deterministic Answer</th>
                  <th className="py-2 pl-3 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {tasks.slice(0, 40).map((t) => (
                  <tr key={t.taskId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-3 align-top">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {CATEGORY_LABELS[t.category]}
                      </div>
                      <div className="font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                        {t.difficulty} · {t.ruleKey}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 align-top text-slate-800 dark:text-slate-200 max-w-md">
                      {t.question}
                    </td>
                    <td className="py-2.5 px-3 align-top font-mono font-medium text-slate-900 dark:text-slate-100">
                      {t.expectedAnswer}
                    </td>
                    <td className="py-2.5 pl-3 align-top text-right font-medium">
                      <span
                        className={
                          t.validationStatus === 'VALID'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }
                      >
                        {t.validationStatus}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

export function GroundTruthValidatorView() {
  const [tasks, setTasks] = useState<BenchmarkTask[]>([]);
  const [scenes, setScenes] = useState<SceneManifest[]>([]);
  const [statusTab, setStatusTab] = useState<'REJECTED' | 'VALID'>('REJECTED');
  const [selectedTask, setSelectedTask] = useState<BenchmarkTask | null>(null);

  // Interactive Validator Probe state
  const [probeSceneId, setProbeSceneId] = useState('');
  const [probeMode, setProbeMode] = useState<'wrong_answer' | 'occluded_object' | 'valid_count'>(
    'wrong_answer',
  );
  const [probeResult, setProbeResult] = useState<BenchmarkTask | null>(null);
  const [probing, setProbing] = useState(false);

  useEffect(() => {
    Promise.all([api.getTasks(), api.getScenes()]).then(([t, s]) => {
      setTasks(t);
      setScenes(s);
      const firstRejected = t.find((x) => x.validationStatus === 'REJECTED');
      setSelectedTask(firstRejected || t[0] || null);
      if (s.length > 0) setProbeSceneId(s[0].sceneId);
    });
  }, []);

  const filtered = tasks.filter((t) => t.validationStatus === statusTab);

  async function runProbe() {
    const scene = scenes.find((s) => s.sceneId === probeSceneId) || scenes[0];
    if (!scene) return;
    setProbing(true);
    try {
      const workers = scene.objects.filter((o) => o.category === 'worker' && o.visible);
      const occludedObj = scene.objects.find((o) => !o.visible);

      const payload =
        probeMode === 'wrong_answer'
          ? {
              sceneId: scene.sceneId,
              question: 'How many workers are visible in the warehouse scene? (Tampered probe)',
              expectedAnswer: String(workers.length + 7),
              answerFormat: 'integer' as const,
              ruleKey: 'count_visible_workers',
              groundTruthObjectIds: workers.map((w) => w.id),
            }
          : probeMode === 'occluded_object'
            ? {
                sceneId: scene.sceneId,
                question: 'How many occluded tool crates are behind the forklift? (Visibility probe)',
                expectedAnswer: '1',
                answerFormat: 'integer' as const,
                ruleKey: 'adversarial_occluded_crate_count',
                groundTruthObjectIds: [occludedObj?.id || 'obj_crate_occluded_1'],
              }
            : {
                sceneId: scene.sceneId,
                question: 'How many workers are visible in the warehouse scene? (Consistency probe)',
                expectedAnswer: String(workers.length),
                answerFormat: 'integer' as const,
                ruleKey: 'count_visible_workers',
                groundTruthObjectIds: workers.map((w) => w.id),
              };

      const res = await api.validateCustomTask(payload);
      setProbeResult(res);
    } finally {
      setProbing(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Ground Truth & Evidence Validator
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Every candidate task must pass 10 automated checks covering PNG integrity, object visibility (&ge;25%), deterministic ground-truth consistency, ambiguity, and leakage isolation.
        </p>
      </div>

      {/* Interactive Validation Probe */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Automated Rejection Gate Probe
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Test how the validator rejects tampered reference answers or invisible-object questions.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={probeSceneId}
              onChange={(e) => setProbeSceneId(e.target.value)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-mono"
            >
              {scenes.map((s) => (
                <option key={s.sceneId} value={s.sceneId}>
                  {s.seed} ({s.difficulty})
                </option>
              ))}
            </select>
            <select
              value={probeMode}
              onChange={(e) =>
                setProbeMode(e.target.value as 'wrong_answer' | 'occluded_object' | 'valid_count')
              }
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
            >
              <option value="wrong_answer">Tampered Ground Truth (+7 workers)</option>
              <option value="occluded_object">Invisible / Occluded Object Evidence</option>
              <option value="valid_count">Consistent Valid Task</option>
            </select>
            <button
              onClick={runProbe}
              disabled={probing}
              className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {probing ? 'Running Checks...' : 'Run Validator Probe'}
            </button>
          </div>
        </div>

        {probeResult && (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-900 dark:text-slate-100">
                Probe Verdict:{' '}
                <span
                  className={
                    probeResult.validationStatus === 'VALID'
                      ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                      : 'text-rose-600 dark:text-rose-400 font-semibold'
                  }
                >
                  {probeResult.validationStatus}
                </span>
              </span>
              <span className="text-xs font-mono text-slate-500">
                Expected: {probeResult.expectedAnswer}
              </span>
            </div>
            {probeResult.rejectionReason && (
              <div className="text-xs text-rose-600 dark:text-rose-400">
                {probeResult.rejectionReason}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Audit List & 10-Point Checklist */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                onClick={() => setStatusTab('REJECTED')}
                className={`px-3 py-1 text-xs font-medium rounded-md ${
                  statusTab === 'REJECTED'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Rejected ({tasks.filter((t) => t.validationStatus === 'REJECTED').length})
              </button>
              <button
                onClick={() => setStatusTab('VALID')}
                className={`px-3 py-1 text-xs font-medium rounded-md ${
                  statusTab === 'VALID'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Valid ({tasks.filter((t) => t.validationStatus === 'VALID').length})
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[500px] overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No {statusTab.toLowerCase()} tasks in current dataset.
              </div>
            ) : (
              filtered.map((t) => (
                <button
                  key={t.taskId}
                  onClick={() => setSelectedTask(t)}
                  className={`w-full text-left py-3 px-2.5 rounded transition-colors ${
                    selectedTask?.taskId === t.taskId
                      ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono text-slate-500 dark:text-slate-400">
                      {t.sceneId.slice(0, 22)}
                    </span>
                    <span
                      className={
                        t.validationStatus === 'VALID'
                          ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                          : 'text-rose-600 dark:text-rose-400 font-medium'
                      }
                    >
                      {t.validationStatus}
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-medium text-slate-900 dark:text-slate-100 line-clamp-2">
                    {t.question}
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          {!selectedTask ? (
            <p className="text-xs text-slate-500">Select a task to inspect its 10 validation checks.</p>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    {selectedTask.taskId} · {selectedTask.ruleKey}
                  </div>
                  <h3 className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                    {selectedTask.question}
                  </h3>
                </div>
                {selectedTask.validationStatus === 'REJECTED' && (
                  <ShieldAlert className="w-5 h-5 text-rose-500 shrink-0" />
                )}
              </div>

              {selectedTask.rejectionReason && (
                <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700 dark:text-rose-300">
                  Rejection Reason: {selectedTask.rejectionReason}
                </div>
              )}

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {selectedTask.validationChecks.map((chk) => (
                  <div key={chk.name} className="py-2.5 flex items-start gap-3">
                    {chk.passed ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 mt-0.5 shrink-0" />
                    )}
                    <div>
                      <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                        {chk.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {chk.detail}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
