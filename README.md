# Scout — AI Competitor Research

Scout uses three API providers:

- **Groq** for structured AI synthesis, analysis and recommendations. The primary model is `GROQ_MODEL`; `GROQ_FALLBACK_MODEL` is tried automatically if the primary request fails.
- **Parallel** for live web search and ranked source excerpts.
- **Exa** for semantic web search and page highlights.

The browser experience starts with a product landing page based on the Maroon
Fintech template and Scout's product overview. Its research links open the
existing Scout workspace, which calls the same backend API.

## Setup

1. Install Node.js 18 or newer.
2. Copy `.env.example` to `.env`.
3. Add your real API keys to `.env`:
   - `GROQ_API_KEY`
   - `PARALLEL_API_KEY`
   - `EXA_API_KEY`
4. Keep `.env` private. It is ignored by Git and keys are only used by the server.
5. Install dependencies and start Scout:

```bash
npm install
npm start
```

`npm start` builds the landing page and starts the Express server.

Open http://localhost:3000.

## Research flow

1. `/api/collect` searches each competitor using Parallel and Exa, combines unique source URLs, then asks Groq to extract evidence-backed claims.
2. Scout checks that every claim URL came from a search result, that the competitor is on the submitted list, and flags old/low-confidence evidence.
3. `/api/analyse` asks Groq to analyse only claims that passed those checks.
4. `/api/advise` asks Groq for recommendations grounded in the analysis.

`GET /api/health` reports whether the three API keys are configured (it never returns the keys).

## Environment variables

```dotenv
GROQ_API_KEY=...
GROQ_MODEL=qwen/qwen3.8-27b
GROQ_FALLBACK_MODEL=openai/gpt-oss-120b
PARALLEL_API_KEY=...
EXA_API_KEY=...
PORT=3000
STALE_MONTHS=18
```
