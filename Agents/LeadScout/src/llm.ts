import { ChatGroq } from "@langchain/groq";
import { createLangChainUsageHandler, type AgentUsage } from "catelog";
import { LeadSchema, type Lead, type LeadInput } from "./schema.js";

export const MODEL = process.env.GROQ_MODEL ?? "openai/gpt-oss-20b";

let llm: ReturnType<typeof build> | null = null;
function build() {
  const chat = new ChatGroq({ model: MODEL, temperature: 0.9, maxRetries: 1 });
  return chat.withStructuredOutput(LeadSchema, { name: "lead" });
}

/**
 * One prospect from Groq through LangChain. Returns null on any failure (no key, rate limit, bad JSON),
 * so the demo always finishes: the caller falls back to the built-in generator.
 */
export async function llmLead(input: LeadInput, taken: string[], usage: AgentUsage, signal: AbortSignal): Promise<Lead | null> {
  if (!process.env.GROQ_API_KEY) return null;
  try {
    llm ??= build();
    const lead = await llm.invoke(
      [
        [
          "system",
          "You generate DEMO sales leads. Invent a FICTIONAL prospect company and a FICTIONAL contact person. " +
            "Never use a real company or a real person. Keep it plausible for the target market. Reply only via the tool.",
        ],
        [
          "human",
          `Find one prospect that would buy from or partner with: ${input.target}.` +
            (input.market ? ` Market: ${input.market}.` : "") +
            (input.region ? ` Region: ${input.region}.` : "") +
            (taken.length ? ` Do not reuse these companies: ${taken.join(", ")}.` : ""),
        ],
      ],
      { callbacks: [createLangChainUsageHandler(usage)], signal },
    );
    return LeadSchema.parse(lead);
  } catch {
    return null;
  }
}

// ─── Offline fallback ────────────────────────────────────────────────

const PRE = ["Nova", "Blue", "Peak", "Orbit", "Kite", "Lumen", "Arc", "Sahyadri", "Indus", "Monsoon", "Vertex", "Saffron", "Pine", "Echo"];
const SUF = ["Labs", "Works", "Systems", "Health", "Retail", "Logistics", "Foods", "Analytics", "Cloud", "Studio", "Partners"];
const FIRST = ["Aarav", "Diya", "Kabir", "Meera", "Rohan", "Isha", "Arjun", "Nisha", "Dev", "Tara", "Sam", "Lena", "Omar", "Priya"];
const LAST = ["Sharma", "Iyer", "Kapoor", "Menon", "Gill", "Rao", "Bose", "Nair", "Patel", "Singh", "Reyes", "Klein"];
const TITLES = ["Head of Growth", "VP Sales", "Founder & CEO", "Head of Operations", "CTO", "Procurement Manager", "Marketing Director"];
const SIZES = ["11-50", "51-200", "201-500", "501-1000"];
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];

export function fallbackLead(input: LeadInput, taken: string[]): Lead {
  let company = `${pick(PRE)} ${pick(SUF)}`;
  for (let i = 0; i < 10 && taken.includes(company); i++) company = `${pick(PRE)} ${pick(SUF)}`;
  const industry = input.market ?? input.target;
  return {
    company,
    industry,
    size: pick(SIZES),
    location: input.region ?? pick(["Bengaluru", "Mumbai", "Delhi NCR", "Pune", "Hyderabad", "Singapore", "London", "Austin"]),
    contact_name: `${pick(FIRST)} ${pick(LAST)}`,
    contact_title: pick(TITLES),
    fit_score: 60 + Math.floor(Math.random() * 38),
    reason: `Growing ${industry} team with an active need that ${input.target} addresses.`,
  };
}
