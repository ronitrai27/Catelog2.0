import { Clock } from "lucide-react";

/** Sign-up is not open yet: this stands where "Get started" was. It links nowhere. */
export function ComingSoon({ className = "" }: { className?: string }) {
  return (
    <span
      role="status"
      title="Sign-ups open soon"
      className={`inline-flex cursor-default select-none items-center gap-1.5 rounded-lg bg-neutral-900 px-5 py-1.5 text-sm font-medium text-white ${className}`}
    >
      Coming soon <Clock className="size-4" />
    </span>
  );
}
