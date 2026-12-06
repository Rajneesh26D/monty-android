# Monty — fix/restore-ai-ui branch plan

Date: 2026-12-06
Branch: `fix/restore-ai-ui`
Last commit before this plan: `55ec106` (`test: confirm flashcards survive a reload`)
Remote: `origin/fix/restore-ai-ui`
Working tree at plan time: clean
Do not merge to `main` or publish a stable release until the user approves.

---

## Branch state

| Item | Value |
| --- | --- |
| Branch | `fix/restore-ai-ui` |
| Last code commit | `55ec10660b6794adabd0943dde05bd7c67555310` |
| Remote branch | `origin/fix/restore-ai-ui` (same commit) |
| Working tree | clean before this plan file |
| Latest successful Android workflow | run `47610346070` |
| Draft release | `v2.5.2` (arm64 + universal APKs) |
| APK already downloaded | `/storage/emulated/0/Download/Monty-2.5.2-arm64-v8a.apk` and `Monty-2.5.2-universal.apk` |
| APK version | `2.5.2` / `20502` |
| Published update manifest | `2.4.5` / `20405` (still on `main`; not touched) |

Already completed on this branch:

- Merged-option splitter integrated into `workspace.ts`, `questions.ts`, `gridPanels.ts`, `aiPlanRunner.ts`, `mathsRecovery.ts`; unit tests pass.
- Quiz import for `.json`, `.md`, `.html`, `.txt` with auto-detection and the Import quiz UI; the reference HTML imports 54 questions.
- Flashcards in Notes (images only, persistent, thumbnail grid, zoomable PPT-style viewer).
- 12 named static themes and the preset grid in Appearance settings.
- Header AI agent/model chip, cloud status events, and failed-cloud status handling.
- Launch update prompt with versions, release notes, skip persistence and `Update`.
- Android installer rewritten around `PackageInstaller` streaming sessions with a legacy intent fallback.
- Layout hardening in `src/app-features.css`.
- All checks passed at `55ec106`: client/server `tsc`, 297 Vitest tests, Vite build, Android native tests and `lintRelease`.

The user tested the `2.5.2` APK and found four remaining problems, described below.

---

## What is actually wrong

1. **The clipping is the AI popover, not the whole page.**
   `.agent-model-popover` is 320px wide and anchored `right: 0` to a chip that sits on the left under the title. At 393px / 135% font it extends about 130px off the left edge — exactly the “ng now / the shared cloud agents…” screenshot. The header chip also renders the hardcoded fallback chain `Gemini → InferX → OpenRouter` as its model, so it runs out of space even with no popover.

2. **The answer note has two separate problems.**
   - Imported quizzes are labelled as PDF answers, and the old imported bank shows no explanation (fresh HTML imports do parse `theoryExplanation`).
   - When grid-panel cloud extraction fails, `localFallbackPanelItem` invents `answerId: '0'` and a placeholder `sourceSolution: "See slide box …"`. That is why the UI claims a PDF answer, marks option A correct, and shows a page reference instead of a real solution. The original slide image exists but is not used as the answer/solution view in that state.

3. **Merged options are created by the fallback parser.**
   `localFallbackPanelItem` matches `a) …` and takes the rest of the line, so `a) 2,120.50 b) 2,520.50` becomes one option. The splitter also cannot repair the persisted form where the first label was stripped (`2,120.50 b) 2,520.50`) because it only accepts a leading label run.

4. **Existing banks are never normalised on load.**
   Extraction-time splitting helps new imports only; the user's already-saved merged bank is returned unchanged by `readBank`.

---

## Plan

### 1. Fix layout / overflow
- Remove the header popover entirely. The chip becomes a compact, non-interactive status pill with a `title` / `aria-label`; detailed progress stays in `AgentStatusBar` inside the import box.
- Make the header survive narrow widths and large fonts:
  - `.header-context`, `.header-status-line`, `.agent-model`, `.agent-model-chip`, `.agent-model-name`, `.cloud-status` all get `min-width: 0` and ellipsis behaviour.
  - Chip shows compact `Agent · model` (strip `:free` and vendor prefixes, truncate to about 14 chars).
  - Collapse or hide the sync text on very narrow phones; keep the dot.
  - Allow the header to grow with `min-height` instead of a hard `height` if 135% text needs it.
- Harden `.page-heading-actions`, `.import-progress`, `.agent-status-bar`, cards and buttons with `min-width: 0`, `max-width: 100%`, wrapping / ellipsis where needed.
- Extend the Playwright overflow check to detect elements whose visible box crosses the left/right viewport edge, not only `scrollWidth`. Run it on Practice (long PDF name + import warning + broken bank), Quiz, Notes, Settings and the answer note at 393px and 320px with `font-size: 135%`.

### 2. AI indicator: agent + real model only
- Add `chain?: string[]` to `AgentStatusEvent`.
- `api.ts` cloud running/failed events: stop putting `Gemini → InferX → OpenRouter` in `model`. Set `model` to the last known real model (or `choosing model`) and put the chain in `chain` / the message.
- `AgentStatusBar` shows the chain and fallback log inside the import progress box.
- Persist the last successful `{agentLabel, model}` to localStorage from `emitAgentStatus`; `AgentModelChip` initialises from it and always shows the real agent + model. If nothing has run yet, show a compact idle chip rather than nothing.
- On success, use the backend/agent metadata already returned (`provider`, `model`) — never the fallback list.

### 3. Fix merged options, including saved banks
- Extend `splitOneMergedOption` / `splitInlineOptions` with expected-index awareness:
  - `["2,120.50 b) 2,520.50", "2,322.50 d) 2,320.50"]` → four separate options.
  - Only split when the internal label is exactly the next expected label, so prose and decimals stay safe.
- Fix `localFallbackPanelItem` to collect **all** labels per line via the splitter, not one regex match per line.
- Add a pure `normaliseBankOptions(bank)` migration and call it from `loadBank` / `saveBank`:
  - derive the current answer index from `answerId`,
  - split merged texts,
  - rewrite option ids / labels while preserving the existing scheme (letters, lowercase letters, or numeric),
  - remap `answerId` and keep the schema valid.
- This repairs the user's existing bank without needing a re-import.

### 4. Honest answers and real solution images
- Add `answerVerified: z.boolean().default(true)` to `mcqSchema` (backward compatible).
- `localFallbackPanelItem` and any cloud panel item with no `correctIndex` are marked `answerVerified: false`; no fabricated option is highlighted and no “See slide box …” placeholder text is stored.
- Legacy placeholder banks are migrated at load: `sourceSolution.text` starting with `See slide box` / the old “Extracted directly from slide box” explanation is removed and the question is marked unverified, while `solutionRegion` is kept.
- `MCQView`:
  - unverified → “Answer review”, no green/red correctness, message “The answer isn't marked in this PDF”, and a real `PdfCropImage` of the slide/solution region (or full page if no region).
  - `pdf` → “Answer key in the PDF”
  - `ai` → “AI-solved from the source”
  - `import` → “Answer from the imported quiz · Question N”, with `explanation` shown.
  - If an explanation is missing, show the imported evidence / filename rather than a false PDF claim.
- `WorkedSolution` shows the actual solution crop; label it “Original solution from the PDF” when it is a slide image.
- New scored tests exclude unverified questions; existing attempts treat them as not scored so they cannot produce a fake result.
- When a cloud / local AI succeeds, its answer and solution text are shown as AI-solved; when the cloud key is failing, the app shows the original slide instead of pretending to know the answer.

### 5. Verification and handover
- Add unit tests for:
  - label-stripped option splitting (real PDF strings),
  - bank migration / answer remapping,
  - fallback options + unverified answer,
  - imported HTML explanation,
  - AI chip never rendering the fallback chain.
- Run client / server `tsc`, the Vitest suite, the Vite / Android web build, and the full Playwright UI suite.
- Inspect real phone-width screenshots from Playwright (and the in-app browser where possible) at 393px and 320px with 135% font before calling it fixed.
- Bump `android-version.json` to `2.5.3` / `20503`.
- Commit and push `fix/restore-ai-ui`, dispatch the Android release workflow, download the new arm64 / universal APKs, verify signatures / checksums, and replace the copies in `/storage/emulated/0/Download/`.
- Do **not** merge to `main` or publish a stable release. The in-app update manifest remains on `2.4.5`, so a true cloud update-install test is still not possible until the user approves publishing from `main`; installing the new APK over 2.5.2 still verifies the package / installer path.

**Recommended policy for unverified PDF questions:** keep them in Practice with the original slide visible, exclude them from new scored tests, and never show a fake “Correct answer” highlight. If they should be hidden from Practice too, change this before implementation.

---

## Files likely to change
- `src/app-features.css`, `src/navigation.css`
- `src/components/AppHeader.tsx`, `src/components/AgentModelChip.tsx`, `src/components/AgentStatusBar.tsx`
- `src/services/api.ts`, `src/services/aiOrchestrator.ts`, `src/services/workspace.ts`
- `src/pdf/optionSplit.ts`, `src/pdf/extractors/gridPanels.ts`, `src/pdf/questions.ts`
- `shared/monty.ts`, `src/components/MCQView.tsx`, `src/components/WorkedSolution.tsx`, `src/core/exams.ts`
- `tests/option-split.test.ts`, `tests/grid-panels-extractor.test.ts`, `tests/quiz-import.test.ts`, new bank-migration test, `tests/ui-review/app.spec.ts`, `tests/ui-review/contrast.ts`
- `android-version.json`

## Real fixtures
- Failing slide PDF: `/data/user/0/ai.antigem/files/home/.antigem/uploads/36689f4563104b2e/CONCEPT PDF_Class PDF_.pdf` (page 7 has the merged options).
- Imported HTML quiz: `/data/user/0/ai.antigem/files/home/.antigem/uploads/dd45800e45d74709/Pronoun_PYQ_Test.html` (54 questions; Q7 has `theoryExplanation`). Never modify this file.
- User screenshots: `/storage/emulated/0/Pictures/.thumbnails/1000000103.jpg` … `1000000108.jpg`.

## Merge policy
Finish and verify the four fixes on `fix/restore-ai-ui`, build and test the APK, then ask the user before merging to `main`. Merging to `main` is a later step and must not happen in the same pass as the fixes.
