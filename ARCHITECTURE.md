# VisionGuard AI — Technical Architecture

## System Overview

VisionGuard AI is structured as a modular full-stack TypeScript application running an Express REST API + SQLite persistence backend alongside a React + Tailwind CSS + Recharts frontend workspace.

```
[Deterministic PRNG + Scene Graph] ---> [Procedural 2.5D SVG->PNG Renderer]
               |                                       |
               v                                       v
       [SceneManifest]                         [/data/images/*.png]
               |                                       |
               +---> [Task Generator]                  |
               |            |                          |
               |            v                          |
               +---> [10-Stage Validator]              |
                            |                          |
               +------------+------------+             |
               |                         |             |
               v                         v             v
      [Rejected Tasks]         [Validated Model-Facing Input]
                                         |
                                         v
                           [Multimodal Model Adapters]
                         (Gemini / OpenAI / Anthropic / Demo)
                                         |
                                         v
                     [Deterministic Scorer & Failure Analysis]
```

## Leakage Isolation Boundary

1. `buildModelFacingTask(task)` strips `expectedAnswer`, `groundTruthObjectIds`, `evidenceSummary`, `validationStatus`, `rejectionReason`, `ruleKey`, and `SceneManifest` fields before any model adapter is invoked.
2. Public model-input export routes (`/api/export?format=json&scope=model_inputs`) return only sanitized `ModelFacingTask` objects.
3. ZIP exports place model-facing artifacts under `model_inputs/` and ground-truth labels + manifests under `evaluator_only/`.

## Security Safeguards

- All provider API keys (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`) are read exclusively on the server via `process.env` and never transmitted to the client bundle.
- All SQLite queries use parameterized prepared statements via `better-sqlite3`.
- Image downloads enforce basename sanitization and `path.resolve` prefix checks against `/data/images/`.
- Generation and evaluation endpoints apply Zod schema validation and per-IP token-bucket rate limiting.
