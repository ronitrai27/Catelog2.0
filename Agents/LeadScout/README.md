# Lead Scout (demo)

LangChain (TypeScript) + Groq, wrapped with the Catelog TS SDK. Built to **show how a hosted agent runs on Catelog**: every step streams live (searches, LinkedIn scans, site crawls, email checks, scoring), and a lead lands every ~30 s.

> Demo only: search steps are simulated, companies and contacts are fictional and use `.example` domains.

## Behaviour
- Input: `target` (company / business / market), optional `market`, `region`, `count`.
- Delivers exactly `count` leads (1 to 20, default 10), ~**30 s each** (`LEAD_SECONDS`) → up to ~10 min.
- Per lead: 6 streamed phases (`task.activity` + `task.progress`), then a `task.delta` line with the lead.
- LLM: Groq only, through `ChatGroq` (`GROQ_MODEL`, default `openai/gpt-oss-20b`) with structured output. Each lead is written first, then the phases stream around it. Token usage is reported through `createLangChainUsageHandler`.
- A Groq error is retried twice; after that the run fails with `MODEL_UNAVAILABLE` and nothing is charged.

## Run
```bash
cp .env.example .env      # add GROQ_API_KEY
npm install
npm run dev               # 2 s per lead, for testing
npm run serve             # 30 s per lead, the real demo
```

```bash
curl -N -X POST localhost:5000/execute -H 'Content-Type: application/json' -H 'Accept: text/event-stream' \
  -d '{"input":{"target":"dental clinics","region":"India","count":10}}'
```

## Publish on Catelog
1. Deploy to any public **https** host (Node 20+): `npm run build && npm run serve:prod`. Set `NODE_ENV=production`, `CATELOG_SECRET_KEY`, `GROQ_API_KEY`.
2. Creator Space → Register → SDK → paste the base URL. Schemas are read from `/schema`.
3. Timeout: 20 min (`maxTimeoutMinute`). Price per lead, at most 20 per run.
4. Dry-run from Creator Space, then publish.
