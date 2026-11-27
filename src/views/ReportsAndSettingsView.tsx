import { useEffect, useState } from 'react';
import { Download, Moon, ShieldCheck, Sun } from 'lucide-react';
import { api } from '../api';
import { type ModelAdapterStatus } from '../types';

export function BenchmarkReportsView() {
  const [report, setReport] = useState<Awaited<ReturnType<typeof api.getReport>> | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .getReport()
      .then(setReport)
      .finally(() => setLoading(false));
  }, []);

  function downloadJsonReport() {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `visionguard_research_report_${report.datasetVersion}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading || !report) {
    return (
      <div className="h-72 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Research Benchmark Report
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Reproducible evaluation methodology, seed provenance, synthetic limitations, and exportable benchmark artifacts.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={downloadJsonReport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="w-3.5 h-3.5" />
            Download Report JSON
          </button>
          <a
            href="/api/export?format=zip"
            download="visionguard_benchmark_v1.zip"
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-700"
          >
            <Download className="w-3.5 h-3.5" />
            Export Full Dataset ZIP
          </a>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Benchmark Methodology & Ground-Truth Independence
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm text-slate-600 dark:text-slate-300">
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Application Domain
            </div>
            <p className="mt-1">{report.methodology.domain}</p>
          </div>
          <div>
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Synthetic Rendering Pipeline
            </div>
            <p className="mt-1">{report.methodology.renderer}</p>
          </div>
          <div className="md:col-span-2">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Independent Ground-Truth Derivation
            </div>
            <p className="mt-1">{report.methodology.groundTruthPolicy}</p>
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 p-5 space-y-2">
        <h2 className="text-sm font-semibold text-amber-900 dark:text-amber-300">
          Synthetic Data Limitations & Real-World Deployment Disclaimer
        </h2>
        <ul className="list-disc pl-5 space-y-1 text-xs text-amber-800 dark:text-amber-200/90">
          {report.limitations.map((lim, i) => (
            <li key={i}>{lim}</li>
          ))}
        </ul>
      </div>

      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-3">
          Reproducibility Seed & SHA-256 Registry ({report.datasetStats.totalScenes} Scenes)
        </h2>
        <div className="overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
                <th className="py-2 pr-3 font-medium">Scene ID</th>
                <th className="py-2 px-3 font-medium">Seed</th>
                <th className="py-2 px-3 font-medium">Difficulty</th>
                <th className="py-2 px-3 font-medium">Environment</th>
                <th className="py-2 pl-3 font-medium">Image SHA-256</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
              {report.datasetStats.seeds.map((s) => (
                <tr key={s.sceneId}>
                  <td className="py-2 pr-3 text-slate-900 dark:text-slate-100">{s.sceneId}</td>
                  <td className="py-2 px-3">{s.seed}</td>
                  <td className="py-2 px-3">{s.difficulty}</td>
                  <td className="py-2 px-3">{s.environmentPreset}</td>
                  <td className="py-2 pl-3 text-slate-500">{s.imageSha256.slice(0, 24)}...</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function SettingsView({
  darkMode,
  onToggleDarkMode,
}: {
  darkMode: boolean;
  onToggleDarkMode: () => void;
}) {
  const [models, setModels] = useState<ModelAdapterStatus[]>([]);

  useEffect(() => {
    api.getModels().then(setModels);
  }, []);

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Platform Settings & Provider Status
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Manage interface appearance and inspect server-side multimodal provider configuration. Credentials are managed exclusively via server environment secrets.
        </p>
      </div>

      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex items-center justify-between">
        <div>
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Interface Theme
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Switch between light and dark inspection surfaces.
          </div>
        </div>
        <button
          onClick={onToggleDarkMode}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          {darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        </button>
      </div>

      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Configured Server-Side Model Adapters
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              All API keys remain strictly on the backend server via environment variables (GEMINI_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY). Configure optional keys in the Secrets panel.
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {models.map((m) => (
            <div key={m.id} className="py-3 flex items-center justify-between gap-4 text-xs">
              <div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {m.name}
                </div>
                <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                  {m.provider} · Slug: <span className="font-mono">{m.modelSlug}</span>
                </div>
              </div>
              <span
                className={`font-medium whitespace-nowrap ${
                  m.isDemo
                    ? 'text-amber-600 dark:text-amber-400'
                    : m.configured
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-400'
                }`}
              >
                {m.isDemo ? 'Offline Demo' : m.configured ? 'Configured' : 'Not Configured'}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
