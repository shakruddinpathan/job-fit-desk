# Job fit desk

> **Live demo:** _coming soon — add your Vercel (or Render) URL here_ · **Demo video:** _add a GIF or video link here_

Upload your resume, paste a job description, and an AI agent tells you whether to apply. It goes beyond a verdict: every skill the job asks for is checked against your resume, and the exact resume line that proves it is marked with a yellow highlighter.

**What you get for each job:**

- A verdict in plain words ("Apply — strong match for this role") and a 0–100 fit score.
- A **skill ledger**: required and nice-to-have skills, each marked *matched*, *partial* or *missing*, with real lines from your resume as evidence.
- Gaps ranked by severity, each with a concrete way to fix it.
- Keywords to add to your resume and an interview prep checklist.
- Job conditions (location, experience, shifts, company type) checked against your preferences, plus what the job doesn't mention (salary, company name, …).
- The full agent trace: every tool call and result, the model used, the time taken and the tokens spent.

Built with **React + TypeScript + Vite** and **Node.js + Express**.

**The same code runs locally and online. Only environment settings change:**

| Where | Provider | Cost | Notes |
|---|---|---|---|
| Your laptop | **Ollama** (`qwen2.5:7b`) | Free | Fully private: nothing leaves your machine |
| Online demo | **Groq** (`openai/gpt-oss-120b`) | Free plan | Fast hosted open model, OpenAI-compatible API |
| Online | **Claude** (Anthropic API) | Paid | Strongest reports |

Pick one with `LLM_PROVIDER=ollama | groq | claude`. If `LLM_PROVIDER` is not set, the key you set decides: `GROQ_API_KEY` means Groq, `ANTHROPIC_API_KEY` means Claude, no key means Ollama.

## Architecture

```
 Browser (React)                              Server (Express)                         LLM
 ───────────────                              ────────────────                         ───
 1. Resume  ── PDF/DOCX/TXT ──► POST /api/resume
                                  resume.ts   unpdf / mammoth → plain text
                                              llm.extractJson(schema) ───────────────► Ollama (format: schema)
                                              validate.cleanProfile()  ◄─────────────  Groq / Claude (forced tool call)
            ◄── { resumeText, profile } ──
    review + edit profile, add preferences
    (saved in localStorage)

 2. Job     ── { jobDescription, profile, ────► POST /api/analyze     analyze.ts
                 resumeText, mode, fresh }      clean the job text (jobText.ts) → cache hit? return it (0 tokens)

                 mode = "fast" (default)        fast.ts — fixed pipeline, 2 LLM calls
                                                  1. llm.extractJson(job facts) ──────────────────► LLM call 1
                                                  2. compare_skills, find_resume_evidence,
                                                     check_job_conditions — plain code, 0 tokens
                                                  3. llm.extractJson(report, compact JSON) ───────► LLM call 2

                 mode = "agent"                 agent.ts — the model plans (max 8 steps)
                                                  │  llm.chat(system, messages, tools) ───────────► model picks a tool
                                                  │  tools.ts runs it (plain code) ◄─────────────── compact result
                                                  │     get_candidate_profile, compare_skills,
                                                  │     find_resume_evidence, check_job_conditions
                                                  └► submit_report → validate.cleanReport()

                                                report.ts — skill ledger built IN CODE, fallback report, gap rules
 3. Report  ◄── { mode, report, skills, conditions, steps, usage, llmCalls, provider, model, durationMs, cached }
```

### Project structure

```
api/
  index.ts      Vercel serverless function: exports the Express app
server/
  app.ts        The Express app: API routes, rate limit, one error handler (exported, not started)
  index.ts      Long-running server (local, Render): serves the built UI + app.listen()
  llm.ts        Provider layer: chat() and extractJson() for Ollama, Groq and Claude,
                output cap, usage counting, Groq 429 retry
  analyze.ts    One analysis: clean job text, cache, run Fast or Agent, finish the report
  fast.ts       Fast mode: 2 LLM calls + deterministic code in between
  agent.ts      Agent mode: the tool-calling loop with nudges and an early-submit guard
  report.ts     Report schema, skill ledger, fallback report, gap rules (shared)
  prompt.ts     All prompts and limits (MAX_STEPS, MAX_TOOL_RESULT_CHARS, …)
  jobText.ts    Removes LinkedIn UI noise, repeated lines and long URLs; caps at 8,000 chars
  cache.ts      Small in-memory cache (50 entries, 24 h) + sha256 helper
  tools.ts      Tool definitions + per-request tool runner + job-condition rules
  skills.ts     Skill name normalisation, matching, resume evidence search
  resume.ts     File → text (unpdf, mammoth), text → profile (LLM)
  validate.ts   Turns untrusted input (LLM output, request body) into typed data
src/
  types.ts      Types shared by server and UI (the API contract)
  api.ts        Fetch calls to the server
  storage.ts    localStorage with try/catch
  engine.ts     "Running on Groq · model" label
  App.tsx       Layout and state for the 3-step flow
  components/   ResumeUpload, ProfileEditor, ChipInput, Toggle, JobInput,
                AnalysisProgress, VerdictHeader, SkillLedger, GapsPanel,
                PrepPanel, ConditionsPanel, TracePanel, Report, …
```

## How the agent loop works (Agent mode)

1. The server sends the system prompt, the cleaned job description and five tool definitions to the model.
2. The model replies with one or more **tool calls**. The server runs each tool and sends the results back as tool messages.
3. This repeats until the model calls **`submit_report`**, which is how the agent finishes.
4. The submitted report is validated in code, and the response is put together from the report and the tool results.

Safety nets, from mild to strong:

| Situation | What happens |
|---|---|
| Model answers without a valid tool call (plain text, empty, malformed) | It is reminded, at most twice: *"Call submit_report now"* |
| Model calls `submit_report` before comparing skills, finding evidence and checking conditions | The submit is refused once, with the list of missing tools |
| It still doesn't submit, or it hits `MAX_STEPS = 8` | A **fallback report** is built in code from the last `compare_skills` and `check_job_conditions` results. The UI says so. |
| A tool gets bad input or throws | The tool returns `{ error }` and the model can try again. The agent never crashes. |
| `check_job_conditions` called with `{}` (common with small models) | The tool asks once for the real fields |
| The report has a bad verdict, a score of 140, a missing array… | `cleanReport` clamps and fills in defaults |

## Design decisions

- **Deterministic tools.** The LLM decides *what to look at*. Plain code decides *what is true*. Skill matching, evidence search and condition rules are ordinary functions: the same input always gives the same output, so they are testable and can't hallucinate. Skill names are normalised (`React.js` = `React`, `JS` = `JavaScript`), and a long job phrase such as *"REST API development and integration"* matches your `REST API` skill. A two-word job skill such as *"Tailwind CSS"* does **not** match plain `CSS`.
- **Evidence grounding.** Evidence must come from `find_resume_evidence`, which returns real resume lines. On top of that, `cleanReport` drops any quoted "evidence" that is not actually in the resume text. Lines that describe work come before plain skill lists.
- **Skill ledger built in code.** The most important part of the report doesn't depend on the model writing well-formed JSON. It is built from the last `compare_skills` result plus `find_resume_evidence` for each skill. That keeps it reliable even with a 7B local model. A missing *required* skill is also always a high-severity gap, enforced in code.
- **Step limit.** `MAX_STEPS = 8` caps cost and latency, and the agent can never loop forever.
- **Provider switch.** `llm.ts` exposes one neutral interface, `chat()` and `extractJson()`, and converts to each API's format. Nothing else in the server knows which provider is running:
  - **Claude**: tool results are grouped in one user message; structured output uses a forced `tool_choice`.
  - **Ollama**: `/api/chat` with `role: "tool"` + `tool_name`; structured output via `format: <JSON schema>`; `temperature: 0`, `num_ctx: 16384`.
  - **Groq**: OpenAI-compatible chat completions over plain `fetch` (no SDK). Tool `arguments` arrive as a JSON *string* and are parsed safely (bad JSON becomes `{}`). The assistant turn is re-sent with its `tool_calls` before the `role: "tool"` results. The `reasoning` field is ignored. If Groq rejects a malformed tool call (`tool_use_failed`), the loop treats it as "no tool call", so the nudge and fallback still apply.
- **No global state.** Tools are created per request with that request's profile and resume, so concurrent users never mix data.
- **Never trust input.** The profile from the browser goes through the same validators as LLM output. Uploads are capped at 4 MB (under Vercel's 4.5 MB request limit), kept in memory, and limited to PDF/DOCX/TXT.
- **Nothing personal in the repo.** The profile comes from the uploaded resume. Preferences have neutral defaults and are editable in the UI.
- **Safe public demo.**
  - Rate limit: 20 API calls per 10 minutes per IP. `trust proxy` is set so it works behind Render's or Vercel's proxy, and the health check is excluded.
  - Size limits: JSON bodies up to 100 KB, job descriptions 50–20,000 characters, uploads up to 4 MB.
  - Uploads are never written to disk, request bodies are never logged, and API keys come only from environment variables.
- **One service.** In production Express serves the built React app from `dist/` and returns `index.html` for every non-`/api` route. The UI calls relative `/api/...` URLs, so there is no CORS and no separate API URL. In development the Vite proxy does the same job.
- **Errors with a fix.** Every API error is `{ error, hint }`, e.g. *"Could not reach Ollama" → "Open the Ollama app and try again"*, or *"Model not downloaded" → "Run: ollama pull qwen2.5:7b"*.

### UI

Clean, premium product look: calm neutrals, one indigo accent, glass cards (16 px radius, soft shadows), the Inter font with a clear type scale. The yellow highlighter is kept only for real resume evidence. Plain CSS with variables, no UI library.

- **Mobile-first**: designed for 360–430 px phones, then tablet and desktop. Single column, 44 px+ tap targets, 16 px inputs (no iOS zoom), no sideways scroll. Each step's main button is full width and sticks to the bottom of the screen; the stepper becomes a compact sticky progress bar.
- **Theme**: light / dark / system switch in the header (sun / moon / screen icons), saved in localStorage, default = system, with a smooth colour cross-fade. Set before first paint, so there is no flash.

- **Hero**: bold headline over a slowly drifting gradient glow, one-line pitch, **Try it now** and **Try with a sample** (a fictional resume + job from `src/sample.ts`, never saved to your browser), "How it works" in 3 steps with icons, and a tech strip showing the active AI provider from `/api/health`.
- **Stepper** (Resume → Job → Report) shows done / current / next. Finished steps collapse to a one-line summary with **Edit**.
- **Modes in plain words**: *Quick check (≈3 s)* and *Deep check: AI plans its own steps (≈10–30 s)*. Every empty state and error says what to do next.
- **Report**: verdict card with an animated score ring, staggered skill bars, a cards grid for gaps / keywords / prep / conditions, and the agent trace as a vertical timeline. While it runs you see the pipeline stages and a live seconds counter.
- **Motion**: 200–300 ms fade + slide-up with stagger, button lift / press, inline spinners, drag-over highlight, upload success check, smooth collapse, toasts ("Copied", "Saved result, no tokens used"). All of it is turned off by `prefers-reduced-motion`.
- **Accessibility**: status is never shown by colour alone (matched = solid bar, partial = hatched, missing = outline, always with a label). Good contrast in both themes, visible focus rings, skip link, keyboard-only use, responsive down to small phones.

## Token optimization

The first version made 5–8 LLM calls per analysis and re-sent the whole conversation every time: system prompt, job description, tool definitions and every tool result. On Groq's free plan (8,000 tokens per minute for `gpt-oss`) a single analysis ran into rate limits. The fixes:

**Two modes.** This is the main trade-off.

| | Fast (default) | Agent |
|---|---|---|
| Who decides the steps | Code, in a fixed order | The model plans and picks tools itself |
| LLM calls | Always 2 | Usually 4–8 |
| Tokens | Lowest | Higher: every call re-sends the prompt, the tool schemas and the conversation so far |
| Good for | Everyday use, free plans | Showing real agent behaviour: planning, tool use, recovery |

Both modes use the **same deterministic tools** and the same report validation, so the skill ledger and conditions are identical. Only the *planning* differs.

**What else saves tokens:**
- **Deterministic tools.** Skill matching, evidence search and condition rules are plain code: 0 tokens, and they can't hallucinate. The LLM only reads the job and writes the report.
- **Compact context.** The resume is never in a prompt. Fast mode's report call gets a small JSON summary: profile skills, job facts, the skill ledger with at most one evidence line of 150 characters per skill, and the conditions. It never gets the full resume or the full job. Agent tools return compact results (`get_candidate_profile` without the resume, `find_resume_evidence` at most 2 lines × 150 characters).
- **Cleaning and truncation.** The job text loses LinkedIn UI noise ("Easy Apply", "Show match details", …), repeated lines and long URLs, and is capped at 8,000 characters. Agent tool results sent back to the model are cut to 1,500 characters; the UI trace keeps the full result. Prompts are short, each call's output is capped at 1,200 tokens, and gpt-oss models run with `reasoning_effort: "low"`.
- **Caching.** Results are kept in server memory, keyed by a SHA-256 hash of mode + profile + cleaned job (plus the resume text and model, so a different resume or model never gets a stale answer). It keeps the last 50 entries for 24 hours. A repeat costs 0 tokens, and the UI shows *"Saved result, no tokens used"* with a **Run again** button (`fresh: true`). Parsed resumes are cached the same way, keyed by the hash of the resume text.
- **Retry instead of fail.** On a Groq `429`, the server waits for `retry-after` (default 5 s, max 20 s) and retries up to 3 times. The trace shows *"Rate limited, retrying in Xs"*.

**Measured.** One run each, on Groq `openai/gpt-oss-120b`, with the same fictional 2,400-character resume and a 2,000-character LinkedIn job post:

| Version | LLM calls | Input tokens | Output tokens | Total tokens | Time |
|---|---|---|---|---|---|
| Before (agent loop, v1) | 6 | 12,291 | 1,301 | **13,592** | 110 s (7 rate-limit waits) |
| After: Fast mode | 2 | 1,784 | 975 | **2,759** (−80%) | 3.1 s |
| After: Agent mode | 5 | 7,079 | 832 | **7,911** (−42%) | 5.0 s |
| After: repeat (cache hit) | 0 | 0 | 0 | **0** | instant |

LLM output varies between runs, so treat these as typical numbers, not exact ones. On the smaller `openai/gpt-oss-20b`, Fast mode was about the same (2 calls, ~2,470 tokens). Agent mode sometimes needed extra reminders for malformed tool calls (up to 8 calls, ~11,800 tokens). Agent mode works best with the 120b model. Every analysis shows its own numbers under **How the agent decided**: mode, provider, model, LLM calls, input and output tokens, and time.

## Tailor my resume

After a report, **Tailor my resume for this job** (`POST /api/tailor`) makes ONE LLM call that reuses the skill ledger and `resumeKeywordsToAdd`, so the job is not analysed again.
It only rewords and reorders what your resume already says: `cleanTailoredResume()` drops bullets not copied from the resume, rejects numbers the resume does not contain, and moves unproven keywords to "Not added (no proof)".
You get before → after bullets with job keywords highlighted, plus Copy all and Download .txt. Results are cached by resume + job + model.

## Run it

Requirements: Node.js 20+.

### Option A: Ollama (free, local, default)

```bash
# 1. Install Ollama from https://ollama.com and open the app
# 2. Download a model that supports tool calling (about 4.7 GB)
ollama pull qwen2.5:7b

# 3. Run the project
npm install
cp .env.example .env        # LLM_PROVIDER=ollama is already set
npm run dev
```

### Option B: Groq (online, free plan)

Create a free API key at [console.groq.com](https://console.groq.com), then in `.env`:

```bash
LLM_PROVIDER=groq
GROQ_API_KEY=your-key
GROQ_MODEL=openai/gpt-oss-120b   # optional, this is the default
```

### Option C: Claude

```bash
LLM_PROVIDER=claude
ANTHROPIC_API_KEY=your-key
# optional: ANTHROPIC_MODEL=claude-sonnet-5-5
```

Then run `npm run dev`.

Open http://localhost:5173, upload your resume, check the profile, paste a job description and click **Analyse this job**. The app shows which provider and model are active in the top-right corner.

### Run it like production

```bash
npm run build && npm start
```

Open http://localhost:3001: one server for both the UI and the API. http://localhost:3001/api/health shows the active provider and model.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | API server (port 3001, auto-reload) + Vite dev server (port 5173) |
| `npm run build` | Type-check everything (`tsc -b`) and build the UI into `dist/` |
| `npm start` | Production server: API + built UI on `PORT` (default 3001) |
| `npm run lint` | Lint with oxlint |

## Deploy on Vercel (recommended)

The same repo runs on Vercel with no code changes:

- **The React app** is built with `npm run build` and served from Vercel's CDN (`dist/`).
- **The API** is one serverless function, [`api/index.ts`](api/index.ts). It exports the same Express app that `npm start` runs, so every route, limit and error message is the same.
- [`vercel.json`](vercel.json) sends `/api/*` to that function and every other URL to `index.html`.

Steps:

1. **Push the repo to GitHub.** Check that `.env` is **not** committed: `git ls-files .env` must print nothing.
2. On [vercel.com](https://vercel.com): **Add New → Project**, then import your GitHub repo.
3. Leave the build settings alone: `vercel.json` already sets the framework (Vite), the build command (`npm run build`) and the output directory (`dist`).
4. **Environment variables** (Project → Settings → Environment Variables):

   | Key | Value |
   |---|---|
   | `LLM_PROVIDER` | `groq` |
   | `GROQ_API_KEY` | your key from console.groq.com |
   | `GROQ_MODEL` | `openai/gpt-oss-120b` (best for Agent mode) or `openai/gpt-oss-20b` |

   `GROQ_API_KEY` alone is enough: without `LLM_PROVIDER` the server picks Groq from the key. Environment variables only apply to **new** deployments, so after adding or changing one, go to **Deployments → ⋯ → Redeploy**.

5. Click **Deploy**. Then open `https://<your-project>.vercel.app/api/health`. It should return `{"ok":true,"provider":"groq",...}`.
6. Open the site, upload a resume, paste a job and run Fast mode.

   If no key is set, the site shows a "No AI is set up on this server yet" banner with the fix instead of failing on upload.

Good to know on Vercel:

- **Uploads are capped at 4 MB**, because Vercel rejects request bodies over 4.5 MB.
- **Each request may run for up to 60 s** (`maxDuration` in `vercel.json`). Fast mode takes about 2–5 s and Agent mode about 5–35 s. On a paid plan you can raise the limit.
- **The cache and the rate limit live in memory.** Serverless instances are reused while they're warm, so both work, but each instance keeps its own copy and a cold start empties it. For a shared cache and limit, use a store like Upstash Redis (see Roadmap).
- To test locally the way Vercel runs it, install the Vercel CLI and run `vercel dev`. Normal development stays `npm run dev`.

## Deploy on Render

Ollama can't run on free hosting, so the online version uses **Groq**. The code is the same; only the environment variables differ.

1. **Push the repo to GitHub.** Check that `.env` is **not** committed: `git ls-files .env` must print nothing. (`.env` is in `.gitignore`.)
2. On [render.com](https://render.com): **New → Web Service**, then connect your GitHub repo.
3. **Build command:** `npm install --include=dev && npm run build`
   (`--include=dev` installs TypeScript and Vite, which the build needs.)
4. **Start command:** `npm start`
5. **Environment variables:**

   | Key | Value |
   |---|---|
   | `LLM_PROVIDER` | `groq` |
   | `GROQ_API_KEY` | your key from console.groq.com |
   | `GROQ_MODEL` | `openai/gpt-oss-120b` |

   Don't set `PORT`: Render sets it, and the server reads it.
6. **Health check path:** `/api/health`
7. Deploy, then open the URL Render gives you. The header shows *Running on Groq · openai/gpt-oss-120b*.

> **Note:** the free plan sleeps when idle, so the first visit after a quiet period can take about a minute. Groq's free plan also has rate limits. If many people try the demo at once, they'll see "Groq free plan rate limit reached. Try again in a minute."

Add the live URL and a demo video/GIF at the top of this README once it's up.

## Roadmap

- [ ] **Evals.** A folder of saved job descriptions with expected verdicts and skills; a script that runs the agent on each one and reports accuracy per provider and model.
- [ ] **Persistent cache and rate limit** (e.g. Upstash Redis or SQLite) so saved results survive restarts and are shared across instances.
- [ ] **Stream the trace live.** Send agent steps over Server-Sent Events so the progress view shows real tool calls as they happen instead of estimated stages.
- [ ] Unit tests for `skills.ts`, `validate.ts` and the condition rules.
- [ ] Compare several jobs side by side.
- [ ] OCR for scanned PDF resumes.
