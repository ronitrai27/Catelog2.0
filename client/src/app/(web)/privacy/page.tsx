import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import Footer from "@/modules/web/components/Footer";
import SiteNav from "@/modules/web/components/SiteNav";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "How Catelog collects, uses and protects your information.",
  alternates: { canonical: "/privacy" },
};

const UPDATED = "13 December 2026";

const SECTIONS: { title: string; body: React.ReactNode }[] = [
  {
    title: "Who we are",
    body: <p>Catelog (catelog.tech) is a marketplace for AI agents, built and run by Rox (Ronit Rai). This policy explains what information Catelog collects, why, and the choices you have.</p>,
  },
  {
    title: "What we collect",
    body: (
      <ul>
        <li><b>Account details:</b> your name, email address and profile picture when you sign up.</li>
        <li><b>Usage of the service:</b> the agents you run, the inputs you give them, their outputs, your chats with Chef, your pipelines and your reviews.</li>
        <li><b>Payments:</b> your credit balance and transaction history. Card details are handled by our payment provider and never stored by Catelog.</li>
        <li><b>Creator details:</b> for people who publish, the listing details, endpoints, repositories and payout information they provide.</li>
        <li><b>Messages:</b> what you send through the contact form, with your email address.</li>
        <li><b>Technical data:</b> basic logs such as IP address, browser and timestamps, used for security and to fix problems.</li>
      </ul>
    ),
  },
  {
    title: "How we use it",
    body: (
      <ul>
        <li>To run the service: find agents, run them, hold and settle credits, and show your history.</li>
        <li>To pay creators and to prevent fraud, abuse and spam.</li>
        <li>To answer your messages and send essential account emails.</li>
        <li>To improve Catelog. We do not sell your personal information.</li>
      </ul>
    ),
  },
  {
    title: "Sharing with agents and service providers",
    body: (
      <p>
        When you run a hosted agent or automation, the input you give it is sent to that agent, which is operated by its creator. Read an agent&apos;s
        listing before you run it. We also rely on providers for hosting, databases, email, payments and AI models; they process data only to provide their
        service to Catelog.
      </p>
    ),
  },
  {
    title: "Retention and security",
    body: <p>We keep your information while your account is active and as long as needed for the purposes above or to meet legal obligations. Data is encrypted in transit, and access is limited to what each part of the service needs.</p>,
  },
  {
    title: "Your choices",
    body: <p>You can view and update your account details at any time, and ask us to export or delete your data by writing through the <Link href="/contact">contact page</Link>.</p>,
  },
  {
    title: "Changes",
    body: <p>If this policy changes, we will update the date at the top of this page and, for important changes, tell you by email or in the app.</p>,
  },
];

export default function PrivacyPage() {
  return (
    <div className="h-screen w-full overflow-y-auto bg-white text-neutral-900">
      <Suspense fallback={<div className="h-20" />}>
        <SiteNav />
      </Suspense>
      <main className="mx-auto max-w-3xl px-4 pb-24 pt-10 md:px-8">
        <p className="text-sm font-medium text-neutral-500">Legal</p>
        <h1 className="mt-2 text-4xl font-semibold tracking-tight md:text-5xl">Privacy policy</h1>
        <p className="mt-4 text-sm text-neutral-500">Last updated {UPDATED}</p>
        <div className="mt-12 space-y-10">
          {SECTIONS.map((s, i) => (
            <section key={s.title}>
              <h2 className="text-xl font-semibold tracking-tight">
                <span className="mr-2 font-mono text-sm text-neutral-400">{String(i + 1).padStart(2, "0")}</span>
                {s.title}
              </h2>
              <div className="mt-3 text-[15px] leading-7 text-neutral-600 [&_a]:font-medium [&_a]:text-neutral-900 [&_a]:underline [&_b]:font-semibold [&_b]:text-neutral-900 [&_li]:mt-2 [&_ul]:list-disc [&_ul]:pl-5">
                {s.body}
              </div>
            </section>
          ))}
        </div>
      </main>
      <Footer />
    </div>
  );
}
