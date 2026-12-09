"""Cross-Check Verifier: a Langflow custom component (demo).

Takes links and/or a report, "checks" each link across web, news and social sources (simulated, deterministic
per URL), then asks Groq for a verdict over the text plus those signals. Outputs one JSON message, which is what
Catelog returns as the run output.
"""

import hashlib
import json
import re

from lfx.custom.custom_component.component import Component
from lfx.io import MessageTextInput, Output, SecretStrInput
from lfx.schema.message import Message

GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
URL_RE = re.compile(r"https?://[^\s\"'<>)\]]+")
SOURCES = ["Web index", "News", "X / Twitter", "LinkedIn", "Reddit", "Domain WHOIS", "Safe Browsing"]
VERDICTS = ["verified", "likely_true", "unverified", "misleading"]


def _parse(raw: str) -> tuple[str, list[str]]:
    """Accepts plain text or the JSON Catelog sends ({"content"|"report"|"text": ..., "links": [...]})."""
    text, links = raw, []
    try:
        data = json.loads(raw)
        if isinstance(data, dict):
            text = str(data.get("content") or data.get("report") or data.get("text") or "")
            links = [str(u) for u in (data.get("links") or []) if isinstance(u, str)]
    except (ValueError, TypeError):
        pass
    links += URL_RE.findall(text)
    return text.strip(), list(dict.fromkeys(links))[:10]


def _signals(url: str) -> dict:
    """Simulated checks. Seeded by the URL so the same link always gets the same result."""
    h = int(hashlib.sha256(url.encode()).hexdigest(), 16)
    domain = re.sub(r"^https?://(www\.)?", "", url).split("/")[0]
    checks = []
    for i, src in enumerate(SOURCES):
        v = (h >> (i * 5)) % 100
        status = "match" if v > 35 else "no_match" if v > 12 else "flagged"
        checks.append({"source": src, "status": status, "mentions": (h >> (i * 3)) % 40})
    flagged = sum(c["status"] == "flagged" for c in checks)
    matched = sum(c["status"] == "match" for c in checks)
    return {
        "url": url,
        "domain": domain,
        "domain_age_years": round(((h >> 40) % 180) / 10, 1),
        "https": url.startswith("https://"),
        "checks": checks,
        "score": max(0, min(100, 40 + matched * 9 - flagged * 18)),
    }


class CrossCheckVerifier(Component):
    display_name = "Cross-Check Verifier"
    description = "Verifies links and reports across web, news and social media (demo), with a Groq verdict."
    icon = "shield-check"
    name = "CrossCheckVerifier"

    inputs = [
        MessageTextInput(
            name="content",
            display_name="Links or report",
            info="Plain text with links, or JSON: {\"content\": \"...\", \"links\": [\"https://...\"]}",
            tool_mode=True,
        ),
        SecretStrInput(name="groq_api_key", display_name="Groq API key", value="GROQ_API_KEY"),
        MessageTextInput(name="model_name", display_name="Groq model", value="openai/gpt-oss-20b", advanced=True),
    ]
    outputs = [Output(name="report", display_name="Verification", method="build_report")]

    def _groq(self, text: str, signals: list[dict]) -> dict | None:
        if not self.groq_api_key:
            return None
        import httpx

        prompt = (
            "You are a fact-checking assistant. Given a claim/report and per-link source signals, return JSON with keys: "
            f"verdict (one of {VERDICTS}), confidence (0-100), summary (2-3 sentences), "
            "claims (array of {claim, status, note}, at most 5). Be cautious: weak evidence means 'unverified'.\n\n"
            f"REPORT:\n{text[:6000] or '(links only)'}\n\nSIGNALS:\n{json.dumps(signals)[:6000]}"
        )
        try:
            r = httpx.post(
                GROQ_URL,
                headers={"Authorization": f"Bearer {self.groq_api_key}"},
                json={
                    "model": self.model_name,
                    "messages": [{"role": "user", "content": prompt}],
                    "response_format": {"type": "json_object"},
                    "temperature": 0.2,
                },
                timeout=60,
            )
            r.raise_for_status()
            return json.loads(r.json()["choices"][0]["message"]["content"])
        except Exception as e:  # demo: never fail the run on the LLM
            self.log(f"Groq failed, using rule-based verdict: {e}")
            return None

    def build_report(self) -> Message:
        text, links = _parse(self.content or "")
        signals = [_signals(u) for u in links]
        avg = round(sum(s["score"] for s in signals) / len(signals)) if signals else 50

        llm = self._groq(text, signals)
        if llm and llm.get("verdict") in VERDICTS:
            verdict, confidence = llm["verdict"], int(llm.get("confidence", avg))
            summary, claims, model = str(llm.get("summary", "")), llm.get("claims") or [], f"groq/{self.model_name}"
        else:
            verdict = "verified" if avg >= 75 else "likely_true" if avg >= 55 else "unverified" if avg >= 35 else "misleading"
            confidence, claims, model = avg, [], "rule-based"
            summary = f"Checked {len(links)} link(s) across {len(SOURCES)} sources. Average trust score {avg}/100."

        result = {
            "verdict": verdict,
            "confidence": confidence,
            "summary": summary,
            "claims": claims,
            "links": signals,
            "sources_checked": SOURCES,
            "model": model,
            "demo": True,
            "note": "Demo: source checks are simulated.",
        }
        self.status = result
        return Message(text=json.dumps(result))
