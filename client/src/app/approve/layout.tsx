import type { Metadata } from "next";

export const metadata: Metadata = { title: "Approve run", robots: { index: false, follow: false } };

export default function ApproveLayout({ children }: { children: React.ReactNode }) {
  return children;
}
