import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after, connection } from "next/server";
import { Suspense } from "react";
import { getAdmin } from "@/chef/admin/access";
import { Recorder } from "@/chef/audit/recorder";
import { Dashboard } from "./dashboard";

export const metadata: Metadata = { title: "Admin", robots: { index: false, follow: false } };

export default function AdminPage() {
  return (
    <Suspense fallback={null}>
      <Gate />
    </Suspense>
  );
}

/** Checked on the server: someone who is not an admin gets the not-found page and none of the dashboard. */
async function Gate() {
  await connection(); // always rendered for the request, never ahead of time: it depends on who is asking
  const admin = await getAdmin();
  if (!admin) notFound();
  const audit = new Recorder();
  audit.userId = admin.userId;
  audit.event("admin_view");
  after(() => audit.flush());
  return <Dashboard email={admin.email} />;
}
