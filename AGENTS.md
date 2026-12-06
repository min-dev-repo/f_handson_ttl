# AGENTS.md

## Stack
- TypeScript 6 (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), ESM (`"type": "module"`).
- Node types, Vitest 5, ESLint 10 with `typescript-eslint` strict config.
- Package manager: **pnpm** (`pnpm-lock.yaml`). Do not use npm or yarn, and do not add dependencies unless asked.
- Source lives in `src/`. Tests are `src/**/*.test.ts`, next to the code they cover.
- Relative imports use the `.js` extension (for example `./limiter.js`).
- Task spec: see `README.md` (LRU + TTL cache in `src/ratelimit/cache/ttlCache.ts`).

## Verify (run all three before calling work done)
```
pnpm typecheck   # tsc --noEmit
pnpm lint        # eslint .
pnpm test        # vitest run
```
Report the actual results, including failures. Do not claim success without running them.

## Scope: minimal diffs
- Change only what the task requires. No drive-by refactors, renames, reformatting, or style churn.
- Keep existing public APIs and signatures unless the task says to change them.
- Do not edit configs (`tsconfig.json`, `eslint.config.js`, `vitest.config.ts`, `package.json`) to make checks pass.
- Do not weaken, skip, or delete existing tests to make them pass. Fix the code instead.
- No `any`, `@ts-ignore`, or `eslint-disable` to silence errors.

## Edge-case testing (required for any behavior change)
Add or update tests that cover:
- **Boundaries:** values at exactly the limit, one below, and one above (for example `now === expiresAt` counts as expired).
- **Unsafe keys:** `__proto__`, `constructor`, `toString`, `hasOwnProperty`. Use `Map`, not plain objects, and assert `Object.prototype` is untouched.
- **Invalid input:** `NaN`, `Infinity`, negatives, non-integers, wrong types, `null`/`undefined`, values past `Number.MAX_SAFE_INTEGER`.
- **Capacity/eviction:** behavior at `maxSize`, and LRU order updated by successful reads.
- **Time:** pass `now` explicitly or use `vi.useFakeTimers()`, and restore real timers in `afterEach`. Never use real sleeps or `setInterval` in code or tests.
- **Memory:** expired or evicted entries are actually removed (check `size()`).

## Git
- Never commit, push, amend, or create branches/PRs unless the user explicitly asks.
- Leave changes in the working tree for review. Do not revert or discard user changes.
