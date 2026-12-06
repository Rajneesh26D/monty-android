# Monty Overhaul Implementation Plan (`v2.6.0` / `20600`)

> [!IMPORTANT]
> **Self-Contained Execution Handoff:** This document is written so either the current agent or another agent can execute the entire implementation, verification, merge to `main`, GitHub Actions APK release build, and user notification end-to-end once approved.

---

## Context & Branch Workflow

- **Workspace:** `d:\monty-android`
- **Current `main` HEAD:** `51437f892dfccf927950a69fba11f31753175c10` (`v2.5.3`, `versionCode: 20503` — already published as GitHub Release `v2.5.3` and live on `monty-mobile.rajneeshdhayal3.chatgpt.site`).
- **Working branch to create from `main`:**
  ```powershell
  Set-Location d:\monty-android
  git checkout main
  git pull origin main
  git checkout -b feat/extractor-quiz-html-overhaul
  ```
- **Version bump required before release (`android-version.json`):**
  - Bump `"versionName": "2.6.0"` and `"versionCode": 20600` (`.github/workflows/android-release.yml` enforces `versionCode` strictly greater than the previous published release `20503`).
- **Workspace hygiene rule:** Untracked local items `.agents/`, `.gravitas/`, `AGENTS.md`, and `release/` MUST remain untracked and MUST NOT be committed.

### Root Causes Diagnosed in Current Codebase
1. **AI Gemini retry loop:** `runWithAgentFallback()` in `src/services/aiOrchestrator.ts` is stateless across page/panel batches. Every batch inside `processDocument`, `generalBank`, `runGridPanelsExtractor`, `runAiGuidedExtractor`, and `recoverMaths` restarts from `agents[0]` (`Gemini`) and `GEMINI_CASCADE_MODELS[0]` even when Gemini already failed or exhausted quota on the previous batch. Worse, when local agents fail and `extractGeneral`/`extractMaths` falls back to Cloud (`/api/extract`), the *next* batch calls `runWithAgentFallback` and hammers Gemini all over again.
2. **Auto-AI triggered on PDF upload:**
   - Learn (`src/App.tsx` → `addDocument` → `processDocument` in `src/services/importer.ts`) automatically runs AI discovery & enrichment on every upload without asking.
   - Practice (`src/components/StudyFolder.tsx` → `addPractice` → `processPractice` in `src/services/workspace.ts`) automatically routes detected `2×2` grid PDFs into `runGridPanelsExtractor` (AI) and invokes `planPdfExtractionStrategy` / `recoverMaths` / `generalBank` (AI) immediately upon picking a PDF.
3. **HTML Practice/Quiz import broken for Parmar SSC & missing Practice import:**
   - Inspected sample file `d:\Profit & Loss MCQ Practice (Q1–Q139) — Parmar SSC.html` (`6,419,177` bytes / ~`6.12 MB`, `139` questions).
   - It defines `const QUESTIONS = [...]` where `options` is an **object** `{"a": "...", "b": "...", "c": "...", "d": "..."}` rather than an array, `correct` is `"b"`, `topic` is `"Basic Profit & Loss"`, `solution` is multi-line text, and `q_img` / `a_img` are raw base64 WebP strings (`UklGR...`, rendered as `data:image/webp;base64,<str>`).
   - `src/services/quizImport.ts` currently rejects object `options`, ignores `q_img`/`a_img`/`topic`, caps at `500` questions, and `addImportedQuiz` in `src/services/workspace.ts` hardcodes `durationMinutes: 15` and does not expose imported sets as selectable banks in Practice or Quiz creation.
4. **AI Agents Dashboard mobile overflow:** `.ai-dashboard-page`, `.ai-kpi-grid`, `.ai-agent-card`, `.auto-model-banner`, and `<code>` blocks inside `src/components/AiAgentsDashboard.tsx` lack `min-width: 0; max-width: 100%; overflow-wrap: anywhere;` and responsive mobile grid rules, causing sections to push outside the viewport on narrow screens.

---

## User Review Required

> [!NOTE]
> **Key Design Decisions (confirm or adjust before execution):**
> 1. **Quiz Mode vs Test Mode defaults:** **Test Mode** remains the default (answers hidden until submission, timer enabled per user setup, scored results + analysis). Selecting **Quiz Mode** hides/disables the timer (`untimed`, no score recorded) and reveals the correct answer, explanation, and question/answer images immediately when an option is tapped.
> 2. **PDF Upload Flow (Learn & StudyFolder):** Picking a PDF saves the file locally first and opens the **Extraction Options Sheet** with **Without AI (Built-in Extractor)** as the primary/default non-AI path, alongside **Built-in Extractor + AI Accuracy Check** and **With AI** (Text-only vs Visual/Image extract), plus the **"Include Question & Answer Images"** toggle across every module (English Vocab/Grammar/Reading/Idioms & Maths).
> 3. **HTML Import Size Cap:** Support local `.html`/`.json`/`.md`/`.txt` imports of **at least 15 MB** (set `MAX_QUIZ_HTML_IMPORT_BYTES = 50 * 1024 * 1024` / 50 MB for local parsing, and store extracted question/answer images cleanly inside the bank attachment in `monty-assets` IndexedDB so `state` JSON stays tiny).

---

## Proposed Changes

### 1. AI Session Fallback Tracker & Unresolved Reporting
Stops infinite Gemini loops across batches, falls back cleanly through priority agents → active cloud agents, and tells the user which questions/pages remain unresolved.

#### [MODIFY] `src/services/aiOrchestrator.ts`
- Add `AiSessionTracker` class / interface:
  - Tracks `exhaustedModels: Set<string>` (`${agentId}:${modelId}`), `exhaustedAgents: Set<string>`, `exhaustedCloudProviders: Set<'gemini' | 'inferx' | 'openrouter'>`, and `localAgentsExhausted: boolean`.
  - When a model fails with `auth`, `not_found`, `400` bad request, `rate` (429), or exhausts its retry budget for transient errors, mark `${agent.id}:${model}` as skipped for the rest of the session.
  - When all eligible models of `agent` are exhausted, mark `agent.id` exhausted for the session so subsequent batches skip straight to the next priority agent (OpenAI → Anthropic → xAI → GitHub → OpenRouter → etc.).
  - When every active personal agent is exhausted, set `tracker.localAgentsExhausted = true` so subsequent batches in the same session skip local agents and go straight to active Cloud agents (if any non-retired cloud agents remain).
- Add `sessionTracker?: AiSessionTracker` option to `runWithAgentFallback()`.

#### [MODIFY] `src/services/api.ts`, `server/general.ts`, `server/maths.ts`, `server/models.ts`
- Pass `sessionTracker` into `processBatch()`, `extractGeneral()`, `extractMaths()`, and `runCustomJsonAi()`.
- Support `skipCloudProviders?: ('gemini' | 'inferx' | 'openrouter')[]` in `/api/extract` and `/api/process` (and honor `vault.prefs.retiredCloudProviders`) so when Cloud Gemini fails in chunk 1, chunks 2+ skip Cloud Gemini and use Cloud InferX / OpenRouter directly.
- If all local + active cloud providers fail in a session, stop further AI calls for the PDF/batch and return/throw structured unresolved metadata (`unresolvedQuestions: number[]`, `unresolvedPages: number[]`, `failureSummary: string`) so the UI tells the user **exactly which questions/pages could not be completed** and provides a 1-tap **"Add / Edit manually"** action (`BankEditor` / `EntryEditor`).

#### [MODIFY] `src/services/importer.ts`, `src/services/workspace.ts`, `src/services/mathsRecovery.ts`, `src/pdf/extractors/gridPanels.ts`, `src/pdf/extractors/aiPlanRunner.ts`
- Create a single `const session = createAiSessionTracker()` per import, recovery, or AI-verification run and thread it through every batch call.

---

### 2. Non-AI-First PDF Upload Architecture, Q&A Image Extraction, Full PDF Preload & AI Accuracy Verification

```mermaid
flowchart TD
  Upload["User picks PDF (Learn or Practice)"] --> SaveLocal["Save PDF locally + Load PDF completely"]
  SaveLocal --> Sheet["Extraction Choice Sheet"]
  Sheet -->|"1. Without AI (Default)"| Builtin["Built-in Extractor\n(Maths / Questions / Worked / Vocab / Idioms / Grid)"]
  Sheet -->|"2. Built-in + AI Accuracy Check"| BuiltinVerify["Built-in Extractor -> AI Verifier\n(fixes only inaccurate items)"]
  Sheet -->|"3. With AI (Text or Image Extract)"| AiMode["AI Strategy / Visual or Text Extract\n(using Session Tracker)"]
  Builtin --> QAToggle{"Include Q & A Images?"}
  QAToggle -->|Yes| AttachCrops["Compute & attach questionRegion + solutionRegion\nin ALL modules (English & Maths)"]
  QAToggle -->|No| TextOnly["Text + options + verified answers only"]
  Builtin --> LaterBtn["PDF Card: optional 'Verify with AI' / 'Enrich with AI'"]
```

#### [NEW] `src/services/pdfSession.ts` (Smooth Full-Document PDF Loading & Caching)
- Replace scattered `openPdf(bytes)` calls per crop/page with a ref-counted `acquirePdfSession(attachmentId, { preloadPages?: boolean, legacy?: boolean })` manager:
  - Loads the PDF completely into the worker once (`numPages` + page text/operator metadata cache `page-v2-${id}-${n}`), reports deterministic preload progress (`"Loading PDF pages 1..N"`), and keeps a bounded LRU rendered-page/crop memory cache so opening the PDF viewer (`src/components/FileViewer.tsx`), turning pages, zooming, and lazy-rendering question/answer crops (`src/services/pdfCrop.ts`, `src/services/workedSolutionImage.ts`, `src/services/vocabularyImage.ts`) are instant and never respawn `PdfWorker` per crop.
- Update `src/components/FileViewer.tsx` (`PdfPages`) so opening a PDF loads the PDF session cleanly with progress feedback before rendering pages, and pre-warms adjacent pages smoothly.

#### [MODIFY] `src/components/PdfImportSheet.tsx` & `src/pdf/extractors/types.ts`
- Reorganize `PdfImportSheet` into clear, user-controlled choices (used in **both** Learn/`App.tsx` and `StudyFolder.tsx`):
  1. **Extraction Engine:**
     - `Without AI (Built-in Extractor)` *(default, zero AI calls)*
     - `Built-in Extractor + AI Accuracy Check` *(extracts locally first, then AI audits & fixes mismatches against original PDF)*
     - `With AI` *(sub-choice: **Image Extract** [renders/crops visuals & diagrams] vs **Normal Text Extract** [text-only], plus Custom Instructions / Strategy)*
  2. **Module-wide Question & Answer Images Option:**
     - Switch: **"Extract Question & Answer images too"** (`captureQuestionAndAnswerImages: boolean`, available in English Vocab, Grammar, Reading, Idioms, and Maths).

#### [MODIFY] `src/App.tsx`, `src/services/importer.ts`, `src/components/WordCard.tsx`, `shared/types.ts`
- **Learn (`App.tsx`):** Clicking `Add PDF` opens `PdfImportSheet` instead of immediately triggering AI!
  - In `Without AI` mode, `processDocument` runs `parsePages()` locally and saves all parsed vocabulary/items immediately with zero AI calls (any incomplete entries remain editable or can be enriched later via an explicit **"Complete missing with AI"** button on `PdfCard`).
  - When **"Extract Question & Answer images too"** is enabled for Vocab/English, record the entry's source PDF bounding box (`sourceRegion?: PdfRegion`, `answerRegion?: PdfRegion` in `Entry` / `shared/types.ts`) in `src/pdf/parser.ts` and render optional **"Show Question Image" / "Show Answer Image"** toggles inside `WordCard.tsx` (alongside `VocabularyImage`).

#### [MODIFY] `src/services/workspace.ts`, `src/pdf/questions.ts`, `src/pdf/workedQuestions.ts`, `src/pdf/extractors/gridPanels.ts`
- In `processPractice()`:
  - **NEVER** auto-invoke `runGridPanelsExtractor` (AI), `planPdfExtractionStrategy` (AI), `recoverMaths` (AI), or `generalBank` (AI) when the user chose `Without AI`.
  - When `Without AI` is chosen:
    - If `detectGridGeometry(pages)` finds a `2×2` / `2×1` slide layout, run the **offline** `sliceGridPanels()` + `localFallbackPanelItem()` (upgraded to also parse answers/worked solutions cleanly without AI!).
    - Otherwise run `MathsParser` / `QuestionParser` / `workedQuestions` / `IdiomsParser` / `parsePages` locally.
    - When `captureQuestionAndAnswerImages` is ON, populate `questionRegion` (stem + options bounding box on `page`) and `solutionRegion` (worked solution / answer key bounding box on `page`) on every extracted `MCQ` across **Maths, Grammar, Reading, and Idioms**!
  - Expose explicit card actions in `StudyFolder.tsx` & `App.tsx`:
    - **Verify & Fix with AI** (runs `verifyExtractedBankWithAi`)
    - **Re-extract** (opens `PdfImportSheet`)

#### [NEW] `src/services/pdfVerifier.ts` (AI Accuracy Verification Pass)
- Implement `verifyExtractedBankWithAi(bank, pages, pdf, options, tracker, progress, signal)` (and `verifyVocabularyEntriesWithAi`):
  - Batches already-extracted questions (`3–5` per batch) alongside their source PDF page text (and page image if `hasVisualContent` or text is sparse or image verification is requested).
  - Prompt instructs AI: *"Check each extracted question, options, correct answer, and solution against the original PDF page. If accurate, return `{ id, accurate: true }`. Only return patched fields when inaccurate or incomplete."*
  - Applies patches non-destructively (accurate items remain untouched), marks verified answers `answerVerified: true`, preserves `questionRegion` / `solutionRegion`, and reports any questions/pages that still failed after fallback exhaustion.

---

### 3. Quiz Mode vs Test Mode & Custom/No-Timer Support Across All Quizzes

#### [MODIFY] `shared/monty.ts` & `shared/types.ts`
- Add `mode: z.enum(['test', 'quiz']).default('test')` to `examSchema` (and `mode?: 'test' | 'quiz'` to `QuizTest` in `shared/types.ts`).
- Keep `durationMinutes` optional on newly imported quizzes (`undefined` until configured, or user-chosen during setup).

#### [MODIFY] `src/components/TestDuration.tsx`
- Update `useTestSetup()` dialog:
  - Add a **Mode** segmented toggle at the top:
    - **Test Mode (Default):** Real test simulation (timed or untimed, answers shown only after submission, scored result & analysis).
    - **Quiz Mode:** Instant answer revealed immediately upon selecting an option, **no timer** (timer controls automatically hidden/disabled, forces `minutes: 0`), **no score**.
  - Include `mode: 'test' | 'quiz'` in `TestSetup`.

#### [MODIFY] `src/services/workspace.ts`, `src/components/StudyFolder.tsx`, `src/App.tsx`, `src/components/ExamScreen.tsx`
- In `addImportedQuiz()` (`src/services/workspace.ts`): **remove hardcoded `durationMinutes: 15`**. Leave `durationMinutes: undefined` so clicking **Start** opens `useTestSetup` (presets `5 / 15 / 30 / 60 min`, custom minutes input, **No timer**, and **Test Mode vs Quiz Mode**), OR let the user pick setup right on import!
- Ensure **every** quiz (created from PDFs, created from imported HTML/JSON banks, created from Bookmarks, or directly imported, in both `StudyFolder.tsx` and `App.tsx`) offers **Quiz Mode vs Test Mode** and custom/no-timer options via `useTestSetup` when starting (if unstarted/unconfigured or on reattempt).
- Add a dedicated **Quiz Mode Runner** in `ExamScreen.tsx` (and `VocabularyExam.tsx` / `StudyFolder.tsx`):
  - Reuses `MCQView` + question palette navigation (`Prev` / `Next` / jump palette / bookmark / `Retry Q`), hides timer & score, and passes `reveal={!!selected}` so selecting an option immediately highlights right/wrong, shows explanation, solution text, and question/answer image toggles!
  - Does not record a scored `latest` test result (exiting returns cleanly to the Quiz tab).

---

### 4. Practice `.html` Direct Import (Zero AI), Question/Answer Image Toggles, Quiz Creation & `>= 15 MB` Support

#### [MODIFY] `shared/monty.ts` & `src/services/quizImport.ts`
- Extend `mcqSchema` in `shared/monty.ts`:
  - `topic: z.string().max(300).optional()`
  - `questionImage: z.string().optional()` (e.g. `data:image/webp;base64,...` or stored asset ref)
  - `solutionImage: z.string().optional()`
- Upgrade `src/services/quizImport.ts`:
  - Support **at least 15 MB** files (raise `MAX_QUESTIONS` from `500` to `5000`; use non-blocking chunked JSON/DOM parsing if needed, and no artificial 5 MB cap — `MAX_UPLOAD_BYTES` in `shared/uploads.ts` is `500 MB`).
  - Support **`options` as an object** (`{ a: "...", b: "...", c: "...", d: "..." }`, sorted deterministically by keys `a..h`) in addition to arrays!
  - Extract `topic`, `solution` / `explanation`, `q_img` / `questionImage` / `question_image`, and `a_img` / `solutionImage` / `answer_image` / `ans_img`:
    - Auto-normalize raw base64 strings into proper Data URLs (`UklGR` → `data:image/webp;base64,`, `iVBOR` → `data:image/png;base64,`, `/9j/` → `data:image/jpeg;base64,`, `R0lGOD` → `data:image/gif;base64,`, or keep existing `data:image/...` URLs).
  - Support **HTML files without `const QUESTIONS`** (plain HTML DOM cards with `<img ...>` inside question/solution containers or pure text-only HTML with no images at all) via `DOMParser` / safe HTML extraction fallback, with **zero AI calls**.
  - Handle text-only questions cleanly when `q_img` / `a_img` are absent or empty.

#### [MODIFY] `src/components/MCQView.tsx`
- Render explicit **"Show Question Image" / "Hide Question Image"** toggle button whenever `question.questionImage` OR `question.questionRegion` is present (collapsed by default so text stays clean, expands inline with tap-to-zoom lightbox!).
- Render explicit **"Show Answer Image" / "Hide Answer Image"** toggle button inside the revealed answer panel whenever `question.solutionImage` OR `question.solutionRegion` OR `WorkedSolution` images are present (plus text solution/explanation, or cleanly text-only when no answer image exists).
- Update `PdfCropImage` / add a shared `ZoomableImageBox` so embedded base64/data-URL images (`q_img`, `a_img`) get the same tap-to-zoom pinch/pan lightbox as PDF crops!

#### [MODIFY] `src/services/workspace.ts` & `src/components/StudyFolder.tsx`
- Add `addImportedPractice(file, folder, commit)` (and unify with `addImportedQuiz`):
  - Enforces minimum **15 MB+** support (allows up to `MAX_UPLOAD_BYTES` / `50 MB` for HTML text safely without locking UI).
  - Parses `.html` / `.htm` / `.json` / `.md` / `.txt` **locally with zero AI**.
  - Saves the `Bank` in `monty-assets` (`saveBank(bank)`) and registers a `practice` attachment (`kind: 'practice'`, `mime: file.type || 'text/html'`, `bankId`, `count: questions.length`, `status: 'ready'`) so it appears in **Practice** (with topic/status/bookmark support & Q/A image toggles) **AND** automatically appears in the **Quiz / Tests → "From PDFs / Question Banks"** checklist so the user can create custom quizzes (by question range or topic) in either **Quiz Mode** or **Test Mode**!
- Add **"Import HTML / Quiz"** button right next to **"Add PDF"** in the **Practice** tab of `StudyFolder.tsx` (every module: Maths, Vocab, Grammar, Reading).

---

### 5. AI Page UI Overflow Fix (`AiAgentsDashboard.tsx` & CSS)

#### [MODIFY] `src/mobile-design.css` & `src/app-features.css`
- Fix horizontal overflow on `.ai-dashboard-page` across `320px`, `393px`, and `135%` font scaling:
  - Add `min-width: 0; max-width: 100%; overflow-x: clip; box-sizing: border-box;` on `.ai-dashboard-page`, `.ai-dashboard-page .panel`, `.ai-key-form`, `.ai-agent-card`, `.ai-kpi-grid`, `.provider-picker`, `.provider-picker-trigger`, `.provider-dropdown`, `.auto-model-banner`, `.ai-advanced-box`, `.agent-status-trace`.
  - Ensure `.ai-kpi-grid` uses `grid-template-columns: repeat(2, minmax(0, 1fr))` on mobile (`1fr` below `360px` or when scaled) instead of inheriting 4 columns.
  - Ensure `.ai-agent-top` wraps cleanly (`flex-wrap: wrap`) and `code`, `.cost-badge`, `.auto-model-banner small`, and `.agent-status-trace code` wrap (`overflow-wrap: anywhere; word-break: break-word; white-space: normal; max-width: 100%;`).

---

## Verification Plan

### 1. Unit & Integration Tests (`Vitest` & TypeScript)
Create/update unit tests covering every new module & bug fix:
- `tests/ai-orchestrator-session.test.ts` (**NEW**): verify `AiSessionTracker` blacklists exhausted Gemini models/provider for the session, moves to the next priority provider without looping back to Gemini, falls back to active cloud agents, skips exhausted cloud providers, and reports exact unresolved questions/pages when all fail.
- `tests/quiz-import.test.ts` (**MODIFY**): add test parsing `d:\Profit & Loss MCQ Practice (Q1–Q139) — Parmar SSC.html` (or fixture matching its exact schema: `const QUESTIONS`, object `options: {a,b,c,d}`, `q_img`/`a_img`, `topic`, `solution`), text-only HTML without images, HTML DOM `<img>` fallback, and `> 5 MB` (e.g. `15 MB`) file size acceptance.
- `tests/practice-no-ai.test.ts` (**NEW**): verify Learn (`addDocument`) and StudyFolder (`addPractice`) perform **zero AI network/orchestrator calls** when importing `Without AI` / default, verify Q&A `questionRegion` + `solutionRegion` attachment in both Maths and English modules, and verify `verifyExtractedBankWithAi` only patches inaccurate items.
- `tests/quiz-mode-timer.test.ts` (**NEW**): verify imported quizzes do not force `15 min`, custom/no-timer options work, and `Quiz Mode` reveals answers immediately with no score/timer while `Test Mode` preserves default exam behavior.
- Run commands:
  ```powershell
  Set-Location d:\monty-android
  npm run check
  npx vitest run --exclude tests/parser.test.ts --exclude tests/monty-parser.test.ts
  ```

### 2. Real Browser / Mobile UI & Overflow Verification (`Playwright`)
- Update `tests/ui-review/app.spec.ts` to test:
  1. **AI Agents Dashboard** at `393px` and `320px` with `135%` font scale (with active/retired/cloud cards + Add API Key form open) — asserting zero horizontal overflow (`review(...)`).
  2. **Practice `.html` import** (with `q_img` & `a_img` + text-only HTML) → **"Show Question Image"** & **"Show Answer Image"** buttons + lightbox zoom + creating a quiz from imported HTML bank.
  3. **Quiz Mode vs Test Mode & Custom Timer / No Timer** on both imported and created quizzes.
  4. **PDF Upload Choice Sheet** (Without AI, Q&A images toggle, With AI Text vs Image extract, AI Verify button).
- Run commands:
  ```powershell
  Set-Location d:\monty-android
  npm run android:sync
  npx playwright test --config playwright.ui-review.config.ts
  ```

### 3. Android Native Tests, Lint & Release APK Build
- Local Android verification (if JDK/Android SDK available, otherwise verified by CI):
  ```powershell
  Set-Location d:\monty-android\android
  ./gradlew testDebugUnitTest lintRelease --no-daemon
  ```
- **Commit, Merge to `main`, & Trigger APK Release:**
  1. Verify `git status` keeps `.agents/`, `.gravitas/`, `AGENTS.md`, and `release/` untracked.
  2. Commit all changes on `feat/extractor-quiz-html-overhaul` (including `android-version.json` bumped to `2.6.0` / `20600`) and push branch.
  3. Check out `main`, pull `origin/main`, merge `feat/extractor-quiz-html-overhaul` cleanly (`--no-ff`), and push `main` to `origin/main` (which triggers `.github/workflows/android-release.yml`; if not auto-triggered, run `gh workflow run android-release.yml --ref main`).
  4. Watch `android-release.yml` to completion (`gh run watch <run-id> --exit-status`).
  5. Verify GitHub Release `v2.6.0` is published (`isDraft: false`, `Latest`), mobile update manifest is live at `https://monty-mobile.rajneeshdhayal3.chatgpt.site/updates/latest.json`, and download + SHA256-verify the APKs into `d:\monty-android\release\`:
     ```powershell
     gh release download v2.6.0 --dir release --clobber
     Get-Content release\SHA256SUMS.txt
     Get-ChildItem release\*.apk | ForEach-Object { (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower() + "  " + $_.Name }
     ```
  6. Notify the user with the merged `main` commit SHA, GitHub Actions run URL & status, published GitHub Release `v2.6.0` URL, APK SHA256 checksums, and UI/test verification summary.
