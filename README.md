# VisionGuard AI

**Synthetic Visual Reasoning Benchmark for Frontier Multimodal AI Models**

VisionGuard AI is a reproducible synthetic benchmark platform focused on **industrial and warehouse safety inspection**. It deterministically generates 2.5D perspective industrial scenes, extracts independent object-level ground-truth manifests, creates visual-understanding tasks across 7 capability categories, validates image-evidence sufficiency, evaluates multimodal AI models via strict leakage-isolated adapters, and reports diagnostic failure analyses.

---

## Key Capabilities

1. **Deterministic Synthetic Scene Engine (`server/sceneGenerator.ts`, `server/sceneRenderer.ts`)**
   - Uses a deterministic Mulberry32 PRNG seeded by user-supplied or reproducible scene seeds.
   - Models camera angles, directional shadows, overhead high-bay light cones, dim/glare/night-shift lighting presets, and 4 difficulty tiers (`EASY`, `MEDIUM`, `HARD`, `EXPERT`).
   - Computes 2.5D perspective bounding boxes and true front-to-back geometric occlusion ratios (`visibilityRatio`) and renders real `1280×720` PNG images via `@resvg/resvg-js`.

2. **Independent Ground Truth & Task Generator (`server/taskGenerator.ts`)**
   - Derives reference answers deterministically from the structured `SceneManifest`—never from evaluated LLMs.
   - Covers 7 benchmark categories:
     - `OBJECT_RECOGNITION` (including hard-hat lookalike disambiguation)
     - `OBJECT_COUNTING`
     - `SPATIAL_REASONING`
     - `PPE_COMPLIANCE`
     - `HAZARD_DETECTION`
     - `VISUAL_RELATIONSHIPS`
     - `EVIDENCE_BASED_REASONING`

3. **10-Stage Evidence & Leakage Validator (`server/validator.ts`)**
   - Verifies PNG magic-byte integrity, object visibility (`>= 25%`), independent rule consistency, bounding-box bounds, spatial ambiguity thresholds, duplicate detection, reproducibility metadata, and zero ground-truth leakage.
   - Automatically quarantines invalid or occluded-evidence tasks with explicit rejection reasons.

4. **Extensible Multimodal Model Adapters (`server/adapters/modelAdapters.ts`)**
   - Server-side adapter architecture supporting **Google Gemini** (`@google/genai`), **OpenAI** (`gpt-4o`), **Anthropic** (`claude-sonnet-4`), and a clearly labeled offline **Demo Heuristic Baseline**.
   - Evaluated models receive **only** the rendered PNG image, question text, and output format instruction.

5. **Reproducible Dataset Export (`server/exporter.ts`)**
   - Exports `JSON`, `JSONL`, `CSV`, and full `ZIP` packages with strict physical separation between `model_inputs/` and `evaluator_only/` directories.

---

## Setup & Running Locally

### Prerequisites
- Node.js `>= 22.0`
- Optional environment variables (configured via AI Studio Secrets or `.env`):
  - `GEMINI_API_KEY`: Enables live Google Gemini multimodal evaluations (`gemini-4-hydrogen`, `gemini-3.1-flash-lite`, `gemini-4-neon`).
  - `OPENAI_API_KEY`: Enables OpenAI GPT-4o vision evaluations.
  - `ANTHROPIC_API_KEY`: Enables Anthropic Claude Sonnet 4 vision evaluations.

### Commands
```bash
npm install
npm run dev      # Start full-stack Express + Vite dev server on port 3000
npm test         # Run automated Vitest test suite
npm run lint     # TypeScript type checking
npm run build    # Build production frontend bundle
npm start        # Run production server (node server.ts)
```

---

## Synthetic Benchmark Scope & Limitations
- Rendered scenes use deterministic 2.5D procedural vector-to-raster graphics rather than photographic sensors.
- High scores on VisionGuard AI measure structured visual reasoning under controlled synthetic variations and **do not** certify real-world industrial safety deployment reliability.
