# Contributing to Relay

Use Node.js 20 or later and Git. No dependency installation is required.

```sh
npm run check
npm run build
```

- `npm run validate` checks routing, local references, metadata and generated adapters.
- `npm test` creates throwaway Git projects and exercises installations, branch comparisons, context, safety and CLI errors.
- `npm run eval` exercises planner decisions, fixture behavior and the anti-slop runtime using a deterministic test double. Follow [the model evaluation guide](evals/README.md) to measure a real reviewer.
- `npm run eval:hooks` replays Codex and Claude Code events against the installed commands in disposable repositories. It is included in `npm run eval`.
- `npm run eval:quality` tests the [implementation checks](docs/quality.md) and [JavaScript benchmark](evals/quality/README.md) offline. It runs in `npm run check`. Use `npm run eval:quality:live -- --host all --task resolver --dry-run` to prepare the three comparison variants without a model call.
- `npm run eval:performance` checks a live panel against matched references. See [performance checks](evals/quality/README.md) for the required reports and thresholds. The offline scheduling and regression controls run in `npm run check`.
- [Live evaluations](evals/live/README.md) are opt-in. `npm run eval:live -- --host all --scenario clean --dry-run` checks setup without making model calls. Keep billable sessions out of `npm run check`.
- `npm run build` writes standalone project overlays under `dist/{codex,claude,cursor,generic,all}`. Include hidden files when inspecting or copying a bundle.

Edit the source directories. Keep one skill per `skills/<name>/SKILL.md` with a matching name and a concise description. Keep the router discoverable and add the new route there. Reference files relative to CORE within agent instructions. Put shared behavioral rules in protocols and decision triggers under the relevant principle index.

A role file starts with a heading followed by a one-line description and the role instructions. The generator uses that description for native discovery. Every reviewer needs a question, evidence requirement and a way to reject a false positive.

When changing review behavior, add a positive example and a nearby case that should stay clean. Keep fixtures synthetic and runnable without network access. Document the uncertainty of model evaluations separately from deterministic test results.
