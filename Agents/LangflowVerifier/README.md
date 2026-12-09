# Cross-Check Verifier (Langflow, demo)

A no-code Langflow agent with one Python custom component. Give it links and/or a report; it "checks" each link
across web, news, X, LinkedIn, Reddit, WHOIS and Safe Browsing, then Groq gives a verdict.

> Demo only: the source checks are simulated (deterministic per URL). The Groq verdict is real.

No Catelog SDK: Catelog calls the flow's Langflow `/api/v1/run/<flow>` endpoint directly.

## Flow
```
Chat Input ──▶ Cross-Check Verifier ──▶ Chat Output
```
Output is one JSON message: `verdict` (verified | likely_true | unverified | misleading), `confidence`, `summary`,
`claims[]`, `links[]` (per-source checks, trust score, domain age), `sources_checked`, `model`, `demo`.
Without a Groq key it falls back to a rule-based verdict.

## Run
```bash
cp .env.example .env        # add GROQ_API_KEY, set the passwords
docker compose up -d        # http://localhost:7860
```
1. Log in with `LANGFLOW_SUPERUSER` / `LANGFLOW_SUPERUSER_PASSWORD`.
2. New Flow → Blank Flow. Drag **Chat Input**, **Cross-Check Verifier** (sidebar → *verification*), **Chat Output**.
3. Wire Chat Input → *Links or report*; *Verification* → Chat Output. The Groq key field picks up `GROQ_API_KEY`.
4. Playground: paste `sample_input.json` and run.
5. Share → API access → set the endpoint name to `cross-check-verifier`. Settings → Langflow API keys → create a key.

```bash
curl -X POST "http://localhost:7860/api/v1/run/cross-check-verifier?stream=false" \
  -H "Content-Type: application/json" -H "x-api-key: $LANGFLOW_API_KEY" \
  -d "{\"input_value\": $(jq -c . sample_input.json | jq -Rs .), \"input_type\": \"chat\", \"output_type\": \"chat\"}"
```
The JSON is at `outputs[0].outputs[0].results.message.text`.

## Publish on Catelog
1. Host it on a public **https** URL (VM + Caddy, or any Docker host).
2. Use a Langflow user that only owns this flow: its API key is what Catelog stores.
3. Creator Space → Register → No-code → Langflow: base URL, endpoint name `cross-check-verifier`, API key.
4. Input fields: `content` (text, required), `links` (list of URLs, optional). Timeout: 120 s.

> Needs the Langflow platform in the worker (`callLangflow`), which isn't added yet. Until then, Langflow shows as "soon" in the register dialog.
