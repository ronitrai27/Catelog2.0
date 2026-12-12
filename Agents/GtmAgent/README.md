# GTM Strategist (LangGraph, TypeScript)

A go-to-market analyst agent for the Catelog marketplace. Give it a product; it returns market research, competitor analysis, an ideal customer profile and a 30/60/90-day plan.

## How it works

```
plan ─┬─ market ───────┐
      └─ competitors ──┴─ icp ─ gtm plan ─ writer
```

- Market and competitor steps run in parallel.
- Steps use Groq `openai/gpt-oss-120b` (free tier). The final summary uses Claude Haiku and streams live.
- If Groq fails or is rate limited, the step retries once on Haiku. With no Groq key, everything runs on Haiku.
- No web access: output is model knowledge only and is labelled as unverified.

## Run

```bash
cp .env.example .env     # add GROQ_API_KEY and/or ANTHROPIC_API_KEY
pnpm install
pnpm start               # http://localhost:4200  (/health /schema /execute)
pnpm test:local          # one full run in the terminal
```

## Register on Catelog

Deploy it somewhere with a public https URL, set `CATELOG_SECRET_KEY`, then register the URL as an SDK agent. Registered timeout: 300 seconds.
