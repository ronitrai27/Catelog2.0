import { z } from "zod";

export const InputSchema = z.object({
  target: z
    .string()
    .min(2)
    .max(200)
    .describe("Company, business or market to find leads for, e.g. 'Razorpay', 'dental clinics', 'B2B SaaS for logistics'"),
  market: z.string().max(100).optional().describe("Market or industry focus (optional), e.g. 'fintech', 'D2C'"),
  region: z.string().max(80).optional().describe("Region or country (optional), e.g. 'India', 'US East Coast'"),
  count: z.number().int().min(1).max(50).default(10).describe("How many leads you want. This demo always delivers 10."),
});

export const LeadSchema = z.object({
  company: z.string().describe("Fictional prospect company name"),
  industry: z.string(),
  size: z.string().describe("Employee range, e.g. '50-200'"),
  location: z.string(),
  contact_name: z.string().describe("Fictional decision-maker name"),
  contact_title: z.string(),
  fit_score: z.number().int().min(0).max(100),
  reason: z.string().describe("One sentence: why this company is a good prospect"),
});

export const OutputLeadSchema = LeadSchema.extend({
  website: z.string(),
  email: z.string(),
  email_status: z.enum(["verified", "likely", "catch_all"]),
});

export const OutputSchema = z.object({
  target: z.string(),
  requested: z.number(),
  delivered: z.number(),
  leads: z.array(OutputLeadSchema),
  summary: z.string(),
  model: z.string(),
  demo: z.literal(true),
  note: z.string(),
});

export type LeadInput = z.infer<typeof InputSchema>;
export type Lead = z.infer<typeof LeadSchema>;
export type OutputLead = z.infer<typeof OutputLeadSchema>;
export type LeadOutput = z.infer<typeof OutputSchema>;
