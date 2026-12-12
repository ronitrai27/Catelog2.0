import type { AgentStream, AgentUsage } from "catelog";
import { llmLead } from "./llm.js";
import { PHASES, playPhase } from "./script.js";
import type { Lead, LeadInput, LeadOutput, OutputLead } from "./schema.js";

const LEADS = Number(process.env.LEADS_PER_RUN ?? 10);
const PER_LEAD_MS = Number(process.env.LEAD_SECONDS ?? 30) * 1000;

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 24) || "company";

/** Contact details always use the reserved .example domain, so no demo lead can point at a real inbox. */
const domainOf = (l: Lead) => `${slug(l.company)}.example`;

function finish(l: Lead): OutputLead {
  const domain = domainOf(l);
  const [first, ...rest] = l.contact_name.toLowerCase().split(/\s+/);
  return {
    ...l,
    website: `https://${domain}`,
    email: `${first}.${slug(rest.join("")) || "team"}@${domain}`,
    email_status: l.fit_score > 85 ? "verified" : l.fit_score > 70 ? "likely" : "catch_all",
  };
}

type Ctx = { stream: AgentStream; usage: AgentUsage; signal: AbortSignal };

/** 10 leads, one every ~30 s. Groq writes each lead first, then its "research" is streamed around it. */
export async function runLeadScout(input: LeadInput, { stream, usage, signal }: Ctx): Promise<LeadOutput> {
  const total = LEADS;
  const leads: OutputLead[] = [];
  const slot = PER_LEAD_MS / PHASES.length;
  /** Share of the bar the lead loop fills; the rest is ranking. */
  const at = (done: number) => (done / total) * 96;

  stream.progress(1, "Demo run: companies and contacts are fictional");
  stream.progress(1, `Planning the search for "${input.target}"`);
  stream.delta(`Finding ${total} leads for **${input.target}**${input.market ? ` · ${input.market}` : ""}${input.region ? ` · ${input.region}` : ""}\n\n`);
  if (input.count !== total) stream.delta(`_Demo agent: you asked for ${input.count}, it always delivers ${total}._\n\n`);

  for (let i = 0; i < total; i++) {
    const prefix = `Lead ${i + 1}/${total}`;
    stream.progress(Math.round(at(i)), `${prefix} · Picking the next candidate`);
    const raw = await llmLead(input, leads.map((l) => l.company), usage, signal);
    const domain = domainOf(raw);

    for (const [p, phase] of PHASES.entries()) {
      await playPhase(stream, phase, { input, lead: raw, domain }, { prefix, from: at(i + p / PHASES.length), to: at(i + (p + 1) / PHASES.length), ms: slot, signal });
    }

    const lead = finish(raw);
    leads.push(lead);
    stream.activity("lead_found", { n: i + 1, company: lead.company, contact: lead.contact_name, fit_score: lead.fit_score });
    stream.delta(`✓ **${i + 1}/${total} · ${lead.company}** (${lead.industry}, ${lead.size}) · ${lead.contact_name}, ${lead.contact_title} · fit ${lead.fit_score}\n`);
  }

  stream.progress(98, "Ranking leads by fit");
  leads.sort((a, b) => b.fit_score - a.fit_score);
  const top = leads[0];
  stream.progress(100, `Done: ${leads.length} leads, best fit ${top.company}`);
  return {
    target: input.target,
    requested: input.count,
    delivered: leads.length,
    leads,
    summary: `${leads.length} demo prospects for ${input.target}. Best fit: ${top.company} (${top.fit_score}).`,
    demo: true,
    note: "Demo agent: companies and contacts are fictional and use .example domains. The search steps are simulated.",
  };
}
