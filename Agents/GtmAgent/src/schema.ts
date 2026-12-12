import { z } from "zod";

export const GtmInputSchema = z.object({
  product: z
    .string()
    .min(10)
    .max(1500)
    .describe("What you are selling, in a few sentences. Example: 'An AI agent that triages support tickets for Shopify stores.'"),
  targetMarket: z
    .string()
    .max(300)
    .optional()
    .describe("Who it is for or where you sell. Example: 'Small Shopify brands in the US'."),
  businessModel: z
    .enum(["saas", "marketplace", "services", "ecommerce", "devtool", "other"])
    .default("saas")
    .describe("How the business makes money."),
  budgetUsd: z
    .number()
    .min(0)
    .max(10_000_000)
    .optional()
    .describe("Monthly go-to-market budget in USD. Leave empty for a bootstrapped plan."),
  stage: z
    .enum(["idea", "mvp", "launched", "growing"])
    .default("mvp")
    .describe("Where the product is today."),
});

export const GtmOutputSchema = z.object({
  summary: z.string().describe("Executive summary, 3 to 4 sentences."),
  marketResearch: z.string().describe("Market size, trends, opportunities and risks (Markdown)."),
  competitorAnalysis: z.string().describe("Named competitors, positioning gaps and how to win (Markdown)."),
  icpAndPositioning: z.string().describe("Ideal customer profile, messaging and value proposition (Markdown)."),
  gtmPlan: z.string().describe("Channels, pricing hints and a 30/60/90-day plan (Markdown)."),
  report: z.string().describe("The full report as one Markdown document."),
});

export type GtmInput = z.infer<typeof GtmInputSchema>;
export type GtmOutput = z.infer<typeof GtmOutputSchema>;
