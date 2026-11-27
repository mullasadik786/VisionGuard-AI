import { useState } from 'react';
import { Eye, EyeOff, RefreshCw } from 'lucide-react';
import { api } from '../api';
import { SceneAnnotator } from '../components/SceneAnnotator';
import {
  DIFFICULTY_LEVELS,
  type DifficultyLevel,
  type SceneManifest,
  type SceneObject,
} from '../types';

interface GenerateViewProps {
  onScenesGenerated: () => void;
}

const PRESET_OPTIONS = [
  { value: '', label: 'Auto by Difficulty' },
  { value: 'daylight_bay', label: 'Daylight Bay (Normal)' },
  { value: 'high_glare_loading', label: 'High-Glare Loading Dock' },
  { value: 'dim_storage', label: 'Dim Storage Aisle' },
  { value: 'night_shift_amber', label: 'Night Shift Amber Lighting' },
];

export function GenerateView({ onScenesGenerated }: GenerateViewProps) {
  const [seed, setSeed] = useState('vg-custom-101');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('MEDIUM');
  const [environmentPreset, setEnvironmentPreset] = useState('');
  const [count, setCount] = useState(1);
  const [generateTasks, setGenerateTasks] = useState(true);
  const [includeAdversarial, setIncludeAdversarial] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultSummary, setResultSummary] = useState<string | null>(null);
  const [generatedScenes, setGeneratedScenes] = useState<SceneManifest[]>([]);
  const [activeSceneIndex, setActiveSceneIndex] = useState(0);
  const [showBoxes, setShowBoxes] = useState(true);
  const [selectedObj, setSelectedObj] = useState<SceneObject | null>(null);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setResultSummary(null);
    setSelectedObj(null);
    try {
      const res = await api.generateScenes({
        seed: seed.trim() || 'vg-auto',
        difficulty,
        environmentPreset: environmentPreset || undefined,
        count,
        generateTasks,
        includeAdversarialCandidates: includeAdversarial,
      });
      setGeneratedScenes(res.scenes);
      setActiveSceneIndex(0);
      setResultSummary(
        `Generated ${res.scenes.length} deterministic scene(s) · ${res.validTasks} valid tasks · ${res.rejectedTasks} rejected tasks`,
      );
      onScenesGenerated();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  const activeScene = generatedScenes[activeSceneIndex] || null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Synthetic Scene Generator
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Deterministically synthesize 2.5D perspective industrial scenes with reproducible random seeds, bounding boxes, occlusion ratios, and ground-truth manifests.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleGenerate}
          className="lg:col-span-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Scene Parameters
          </h2>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Deterministic Seed
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={seed}
                onChange={(e) => setSeed(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="button"
                onClick={() => setSeed(`vg-bay-${Math.floor(100 + Math.random() * 899)}`)}
                title="Randomize seed"
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Difficulty Tier
            </label>
            <div className="grid grid-cols-2 gap-2">
              {DIFFICULTY_LEVELS.map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setDifficulty(lvl)}
                  className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors ${
                    difficulty === lvl
                      ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Lighting & Environment
            </label>
            <select
              value={environmentPreset}
              onChange={(e) => setEnvironmentPreset(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
            >
              {PRESET_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Batch Count (1–8)
            </label>
            <input
              type="number"
              min={1}
              max={8}
              value={count}
              onChange={(e) => setCount(Math.max(1, Math.min(8, Number(e.target.value) || 1)))}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="space-y-2.5 pt-1">
            <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={generateTasks}
                onChange={(e) => setGenerateTasks(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              Auto-generate & validate benchmark tasks
            </label>

            <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeAdversarial}
                onChange={(e) => setIncludeAdversarial(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              Include occluded adversarial test candidate
            </label>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {resultSummary && (
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-700 dark:text-emerald-300">
              {resultSummary}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors"
          >
            {submitting ? 'Rendering Scene PNG...' : 'Generate Synthetic Scene'}
          </button>
        </form>

        <div className="lg:col-span-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          {!activeScene ? (
            <div className="py-20 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No newly rendered scene in preview yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Configure a deterministic seed and difficulty tier on the left to render a 1280×720 PNG warehouse scene and inspect its structured manifest.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {activeScene.sceneId}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Seed: {activeScene.seed} · {activeScene.difficulty} · {activeScene.environmentPreset} · {activeScene.objects.length} objects
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {generatedScenes.length > 1 && (
                    <div className="flex items-center gap-1">
                      {generatedScenes.map((s, idx) => (
                        <button
                          key={s.sceneId}
                          onClick={() => setActiveSceneIndex(idx)}
                          className={`px-2.5 py-1 text-xs font-mono rounded-md ${
                            idx === activeSceneIndex
                              ? 'bg-indigo-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          #{idx + 1}
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    onClick={() => setShowBoxes((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    {showBoxes ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    {showBoxes ? 'Hide Boxes' : 'Show Boxes'}
                  </button>
                </div>
              </div>

              <SceneAnnotator
                scene={activeScene}
                showBoxes={showBoxes}
                onSelectObject={(o) => setSelectedObj(o)}
              />

              {selectedObj && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs font-mono">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {selectedObj.id} · {selectedObj.displayLabel}
                  </div>
                  <div className="mt-1 text-slate-600 dark:text-slate-400">
                    BBox: [{selectedObj.bbox.x}, {selectedObj.bbox.y}, {selectedObj.bbox.w}, {selectedObj.bbox.h}] · Visibility: {Math.round(selectedObj.visibilityRatio * 100)}% ({selectedObj.visible ? 'Visible' : 'Occluded'}) · Attributes: {JSON.stringify(selectedObj.attributes)}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Exit Obstructed</span>
                  <div className="font-mono font-medium mt-0.5 text-slate-900 dark:text-slate-100">
                    {activeScene.safetyConditions.emergencyExitObstructed ? 'Yes' : 'No'}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Walkway Blocked</span>
                  <div className="font-mono font-medium mt-0.5 text-slate-900 dark:text-slate-100">
                    {activeScene.safetyConditions.walkwayBlocked ? 'Yes' : 'No'}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Active Spills</span>
                  <div className="font-mono font-medium mt-0.5 text-slate-900 dark:text-slate-100">
                    {activeScene.safetyConditions.activeSpillsCount}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">PPE Violations</span>
                  <div className="font-mono font-medium mt-0.5 text-slate-900 dark:text-slate-100">
                    {activeScene.safetyConditions.ppeViolationsCount}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
