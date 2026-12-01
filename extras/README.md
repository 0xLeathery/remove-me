# extras: parked modules

Code kept for possible later use. It is **not** part of the app: it is excluded from TypeScript, lint, tests and the default dependencies, and nothing in `src/` may import it.

| Path | What it was | Known problems |
|---|---|---|
| `lib/ai/` | LLM analysis of a broker's opt-out page (Vercel AI SDK; Anthropic, OpenAI, Google, Ollama) | Hard-coded model IDs are stale (`providers.ts`); output schema has no selectors or steps |
| `lib/scraping/` | Playwright page capture and Cheerio HTML clean-up | Opens any URL it is given; launches Chromium with `--no-sandbox` |
| `lib/submission/form-filler.ts` | Headless form filling | Assumes success if no exception is thrown; single static form only |
| `lib/submission/captcha-solver.ts` | 2captcha integration | Token injection does not call real widget callbacks |
| `types/ai.ts` | Types for the above | |

Their imports (`@/lib/...`, `@/types/...`) and dependencies (`ai`, `@ai-sdk/*`, `playwright`, `cheerio`, `@2captcha/captcha-solver`) no longer resolve. Anything brought back must be re-wired, tested and made opt-in.

The planned use is an optional "draft a registry entry from a broker's privacy-policy URL" helper (roadmap M5).
