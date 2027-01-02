# ADR-015: Readability-First Governance, Four-Tier Quality Model & Steady-State Operations Charter

- **Date**: 2026-12-31
- **Status**: Accepted
- **Related Laws & Gates**: Law 1, Law 2, Law 4, Law 10 · [`test/gates/architecture-fitness.test.mjs`](../../test/gates/architecture-fitness.test.mjs) · [`test/gates/bundle-budget.test.mjs`](../../test/gates/bundle-budget.test.mjs) · [`scripts/health-report.mjs`](../../scripts/health-report.mjs) · [`scripts/release-check.mjs`](../../scripts/release-check.mjs)

## Context & Trigger
Legacy documentation (`AGENTS.md`, `.github/ARCHITECTURE.md`, `.github/CONTRIBUTING.md`) still quoted an older `<= 40 KB` raw-source ceiling per file, while `test/gates/architecture-fitness.test.mjs` had already been relaxed to `800 lines / 128 KiB` anti-blob with `160 B/line` readability headroom. Meanwhile, `LEGACY_SIZE_RATCHET` retained 4 deleted ghost paths and 11 files that had already been refactored below `800` lines, and contributors occasionally hand-compressed business JS onto single 1,000–12,000 character lines to stay under legacy file limits.

## Decision
1. **Separate three artifacts cleanly**: (A) human/agent-maintained source code (`<= 800 lines / 128 KiB` anti-blob, strict readability priority), (B) build-time compiled/compressed/signed delivery bundles (`esbuild + deflateB91`, dev-only), and (C) injected runtime CDP payloads (strictly gated by `Law 4` `bundle-budget.test.mjs`, `Ch1 < 512,000 B`, 32 on-demand channels `Ch2–Ch32`).
2. **Codify the Readability-First Non-Regression Rule**: Never sacrifice variable semantics, cohesive decomposition, comments, or error handling to satisfy line, byte, or static gates. Block new non-asset handwritten business source files from introducing hand-obfuscated single lines (`> 500` chars with `>= 4` semicolons), while tracking legacy compressed files in a strictly non-growing ratchet and `npm run health`.
3. **Adopt Four-Tier Governance (A / B / C / D)** in [`.github/ARCHITECTURE.md`](../../.github/ARCHITECTURE.md): Tier A deterministic security/data/zero-runtime-dep hard blocks; Tier B structural/budget/architecture constraints with ADR exception tracking; Tier C continuous heuristic health alerts (`npm run health`); Tier D explicit human & real-device acceptance (`manualPending` in `npm run release:check`).
4. **Tighten stale ratchets & unify doc/gate truth**: Remove 4 deleted ghost entries, graduate 11 shrunken `<= 800 L` files out of `LEGACY_SIZE_RATCHET`, compute legacy anti-blob ceilings from actual line counts (`max(curLines * 160, 131072)` for non-CSS source), dynamically discover all `docs/adr/ADR-*.md` and `test/gates/*.test.mjs`, and verify both `esbuild` and zero-`node_modules` paths in CI.

## Consequences, Verification & Rollback
- **Impact**: Zero runtime performance or user-data impact; old configs, third-party plugins, and external themes remain 100% compatible.
- **Verification**: `npm run test:gates`, `npm run version:check`, `npm run lint`, `npm run health`, `npm run release:check -- --channel dev|beta`.
- **Rollback**: Pure governance/gate/tooling commit; reversible independently without altering shipped runtime code.
