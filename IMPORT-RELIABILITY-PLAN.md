# Import Reliability Plan (HTML + PDF AI extraction)

Status: implemented on `main`, pending build + APK release verification.

## Problems reported

1. HTML quiz import failed for a valid `tense_practice_quiz.html` file.
2. PDF → Practice / Quiz AI extraction threw raw Zod validation dumps
   (e.g. `["questions",15,"options",2,"text"]`).
3. Retired Gemini models (`gemini-4-hydrogen`, `gemini-3.8-flash`) were still configured.
4. Configured providers were not all tried; OpenRouter should be first.
5. The PDF import sheet showed two overlapping image controls.

## Fixes

### 1. Generic HTML quiz parser — `src/services/quizImport.ts`

- Scan every `const|let|var|window.<name> = [...]` array in the page instead of a
  hardcoded `QUESTIONS` variable.
- Tolerate JavaScript object literals (unquoted keys, trailing commas) without
  executing page code.
- Pick the array with the most question-shaped objects, so unrelated arrays are ignored.
- Support stems from `stem`, `question`, `prompt`, `questionText`, `question_text`.
- Support options as arrays or `{a,b,c,d}` objects; support `answer` letters/indices.
- Use `correction` / `explanation` / `solution` for feedback.
- Fallback to readable page text only (never raw HTML source).

### 2. Tolerant AI choice handling

- New `shared/choice-repair.ts`: trims choices, removes blanks/duplicates, remaps the
  correct answer, and returns `null` when fewer than two usable choices remain.
- Applied in `shared/ai-validators.ts`, PDF extractors (`aiPlanRunner.ts`,
  `gridPanels.ts`), `pdfVerifier.ts`, and `workspace.ts`.
- AI prompts now explicitly forbid blank/duplicate choices and ask to omit unusable
  questions instead of returning them.
- Validation drops/repairs only the broken questions instead of failing the batch.

### 3. Save-time safety net

- `sanitizeBankForSave` in `src/pdf/optionSplit.ts` removes blank/duplicate options and
  drops questions that cannot have two real choices.
- `saveBank` sanitizes before `bankSchema.parse`, records a short warning with the number
  of skipped questions, and converts any remaining Zod failure into a friendly message via
  `src/services/errors.ts`.
- UI catch handlers use `userFacingError`, so no raw validation dump is shown.

### 4. Provider priority and model list

- Removed `gemini-4-hydrogen` and `gemini-3.8-flash`; kept the rest of the Gemini models.
- New priority tiers: OpenRouter (1) → Gemini (2) → OpenAI/Claude/xAI/GitHub/etc.
- One-time vault migration (`priorityVersion`) updates untouched old defaults while
  keeping manual reorders.
- Client cloud chain and server cloud attempts are now OpenRouter → Gemini → InferX.
- `runWithAgentFallback` keeps iterating every enabled agent/model before failing.

### 5. Single image control

- Removed the separate “Extract Question & Answer images too” checkbox.
- Kept the Image Extract / Normal Text Extract selector.
- `captureVisualCrops` now derives from `aiVariant === 'image'`; initial selection follows
  `defaultCaptureImages`.

## Verification

- Client and server TypeScript checks pass.
- CI-equivalent Vitest run passes: 59 files, 333 tests
  (`--exclude tests/parser.test.ts --exclude tests/monty-parser.test.ts`).
- The excluded parser suites only fail locally because their private PDF fixtures are not
  present in this checkout.
- Sample HTML (`tense_practice_quiz.html`) now imports all 75 questions.
- Android web bundle builds successfully into `android-dist`.
- Playwright UI review cannot run on the Android host (Playwright reports
  `Unsupported platform: android`); the GitHub workflow runs it on Ubuntu before the APK
  build.
- Version bumped to 2.6.2 (20602), commit/push `main`, then watch the Android APK
  workflow.
