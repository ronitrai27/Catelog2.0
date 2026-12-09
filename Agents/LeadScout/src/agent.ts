import type { AgentStream, AgentUsage } from "catelog";
import { fallbackLead, llmLead, MODEL } from "./llm.js";
import { emitPhase, PHASES, sleep } from "./script.js";
import type { LeadInput, LeadOutput, OutputLead } from "./schema.js";

const LEADS = Number(process.env.LEADS_PER_RUN ?? 10);
const PER_LEAD_MS = Number(process.env.LEAD_SECONDS ?? 30) * 1000;

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 24) || "company";

/** Contact details always use the reserved .example domain, so no demo lead can point at a real inbox. */
function finish(l: Awaited<ReturnType<typeof fallbackLead>>): OutputLead {
  const domain = `${slug(l.company)}.example`;
  const [first, ...rest] = l.contact_name.toLowerCase().split(/\s+/);
  return {
    ...l,
    website: `https://${domain}`,
    email: `${first}.${slug(rest.join("")) || "team"}@${domain}`,
    email_status: l.fit_score > 85 ? "verified" : l.fit_score > 70 ? "likely" : "catch_all",
  };
}

type Ctx = { stream: AgentStream; usage: AgentUsage; signal: AbortSignal };

/** 10 leads, one every ~30 s. Each lead: six streamed "research" phases while Groq writes the lead in parallel. */
export async function runLeadScout(input: LeadInput, { stream, usage, signal }: Ctx): Promise<LeadOutput> {
  const total = LEADS;
  const leads: OutputLead[] = [];
  const slot = PER_LEAD_MS / PHASES.length;
  let usedLlm = false;

  stream.step(`Planning search for "${input.target}"`);
  stream.delta(`Finding ${total} leads for **${input.target}**${input.market ? ` · ${input.market}` : ""}${input.region ? ` · ${input.region}` : ""}\n\n`);
  if (input.count !== total) stream.delta(`_Demo agent: you asked for ${input.count}, it always delivers ${total}._\n\n`);

  for (let i = 0; i < total; i++) {
    const n = i + 1;
    const taken = leads.map((l) => l.company);
    const pending = llmLead(input, taken, usage, signal); // runs while the phases stream

    for (let p = 0; p < PHASES.length; p++) {
      const pct = Math.min(95, Math.round(((i + p / PHASES.length) / total) * 95));
      emitPhase(stream, PHASES[p], { input, n, total }, pct);
      await sleep(slot, signal);
    }

    const fromLlm = await pending;
    usedLlm ||= fromLlm !== null;
    const lead = finish(fromLlm ?? fallbackLead(input, taken));
    leads.push(lead);
    stream.activity("lead_found", { n, company: lead.company, fit_score: lead.fit_score });
    stream.delta(`✓ **${n}/${total} · ${lead.company}** (${lead.industry}, ${lead.size}) · ${lead.contact_name}, ${lead.contact_title} · fit ${lead.fit_score}\n`);
  }

  stream.progress(98, "Ranking leads by fit");
  leads.sort((a, b) => b.fit_score - a.fit_score);
  const top = leads[0];
  return {
    target: input.target,
    requested: input.count,
    delivered: leads.length,
    leads,
    summary: `${leads.length} prospects for ${input.target}. Best fit: ${top.company} (${top.fit_score}). ${leads.filter((l) => l.email_status === "verified").length} verified email(s).`,
    model: usedLlm ? `groq/${MODEL}` : "built-in demo generator",
    demo: true,
    note: "Demo agent: companies and contacts are fictional and use .example domains. The search steps are simulated.",
  };
}
