"use client";

import { CircleCheck, CircleX, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "cn";
import { semScore, type FlatField, type Mapping, type Transform } from "../../../../../convex/lib/pipelineIO";
import { AgentLogo } from "../agent-logo";
import { creditsFor } from "./agent-picker";
import { CreditBadge } from "./credit-badge";
import { editableInputs, upstreamFields, type Step } from "./types";

const SELECT =
  "h-8 w-full min-w-0 rounded-sm border border-neutral-300 bg-neutral-100 px-2 text-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:border-input dark:bg-input/30";

/** Transform to use when the user picks a source by hand. */
function transformFor(from: FlatField, to: FlatField): Transform {
  if (to.sem === "json") return "none"; // a list or object is handed over as it is
  const m = semScore(from, to);
  if (m) return from.inArray && m.transform === "none" ? "first_item" : m.transform;
  return from.type === "object" || from.type === "array" ? "to_json" : "to_string";
}

export function StepCard({
  steps,
  index,
  locked,
  onChange,
  onRemove,
  onTrace,
}: {
  steps: Step[];
  index: number;
  locked: boolean;
  onChange: (next: Step) => void;
  onRemove?: () => void;
  onTrace?: () => void;
}) {
  const step = steps[index];
  // an agent is never connected to its own output
  const upstream = upstreamFields(steps, index).filter((u) => steps.find((s) => s.id === u.stepId)?.agent.slug !== step.agent.slug);
  // what the user can pick by hand, whatever the fields are called (the automatic wiring is far stricter): a list takes
  // any list, an object any object, text takes any text, list or object
  const fits = (u: FlatField, to: FlatField) =>
    to.sem === "json" ? u.type === to.type && !u.inArray : semScore(u, to) !== null || u.type === "string" || (to.type === "string" && (u.type === "array" || u.type === "object"));
  const fields = editableInputs(step.inputs);
  const credits = creditsFor(step.agent.minMicros);

  const setMapping = (input: FlatField, source: string) => {
    const rest = step.mappings.filter((m) => m.input !== input.path);
    if (!source) return onChange({ ...step, mappings: rest });
    const from = upstream.find((f) => f.path === source);
    if (!from) return;
    const mapping: Mapping = { input: input.path, source, transform: transformFor(from, input), score: 1, kind: "direct" };
    onChange({ ...step, mappings: [...rest, mapping], manual: { ...step.manual, [input.path]: "" } });
  };
  const setManual = (path: string, value: string) => onChange({ ...step, manual: { ...step.manual, [path]: value } });

  return (
    <div
      data-canvas-node
      className={cn(
        "w-full rounded-xl border bg-white p-4 shadow-sm dark:bg-neutral-900",
        step.status === "running" && "border-blue-500",
        step.status === "failed" && "border-red-500",
        step.status === "succeeded" && "border-emerald-500",
        step.status === "idle" && "border-border",
      )}
    >
      <div className="flex items-center gap-3">
        <AgentLogo name={step.agent.name} logoUrl={step.agent.logoUrl} className="size-9 text-sm" animated={false} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">
            <span className="mr-1.5 font-mono text-[11px] font-normal text-muted-foreground">{index + 1}</span>
            {step.agent.name}
          </p>
          <div className="mt-0.5 truncate text-xs text-muted-foreground">{credits !== null ? <CreditBadge value={credits} /> : step.agent.slug}</div>
        </div>
        <StatusBadge step={step} />
        {onRemove && !locked && (
          <Button variant="ghost" size="icon-sm" aria-label="Remove step" onClick={onRemove}>
            <Trash2 className="size-3.5" />
          </Button>
        )}
      </div>

      {fields.length > 0 && (
        <div className="mt-3 space-y-2.5 border-t border-border pt-3">
          {fields.map((f) => {
            const mapped = step.mappings.find((m) => m.input === f.path && m.source);
            const isDefault = step.mappings.some((m) => m.input === f.path && m.kind === "default");
            const manual = step.manual[f.path] ?? "";
            const missing = f.required && !f.hasDefault && !mapped && !manual.trim();
            return (
              <div key={f.path}>
                <label className="mb-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span className="font-mono text-foreground">{f.key}</span>
                  {f.required && !f.hasDefault && <span className="text-red-500">*</span>}
                  <span className="rounded bg-neutral-100 px-1 font-mono text-[10px] dark:bg-neutral-800">{f.sem}</span>
                  {mapped && mapped.transform !== "none" && <span className="text-amber-600">{mapped.transform.replace(/_/g, " ")}</span>}
                </label>
                {upstream.length > 0 && (
                  <select
                    disabled={locked}
                    className={cn(SELECT, "mb-1")}
                    value={mapped?.source ?? ""}
                    onChange={(e) => setMapping(f, e.target.value)}
                  >
                    <option value="">{isDefault ? "Use default" : "Type a value"}</option>
                    {upstream
                      .filter((u) => u.path === mapped?.source || fits(u, f))
                      .map((u) => (
                        <option key={u.path} value={u.path}>
                          {u.stepName}: {u.path.split(".").slice(1).join(".")}
                        </option>
                      ))}
                  </select>
                )}
                {!mapped && <ValueInput field={f} value={manual} invalid={missing} disabled={locked} onChange={(v) => setManual(f.path, v)} />}
              </div>
            );
          })}
        </div>
      )}

      {(step.error || step.runId) && (
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-2.5 text-xs">
          <span className={cn("min-w-0 truncate", step.error ? "text-red-600" : "text-muted-foreground")}>{step.error ?? "Run saved to your Runs"}</span>
          {step.runId && onTrace && (
            <button type="button" className="shrink-0 font-medium underline-offset-2 hover:underline" onClick={onTrace}>
              View trace
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function ValueInput({
  field,
  value,
  invalid,
  disabled,
  onChange,
}: {
  field: FlatField;
  value: string;
  invalid: boolean;
  disabled: boolean;
  onChange: (v: string) => void;
}) {
  if (field.enumValues) {
    return (
      <select disabled={disabled} className={SELECT} value={value || String(field.defaultValue ?? "")} onChange={(e) => onChange(e.target.value)}>
        {field.enumValues.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  }
  if (field.type === "boolean") {
    return (
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" disabled={disabled} checked={(value || String(field.defaultValue ?? "false")) === "true"} onChange={(e) => onChange(String(e.target.checked))} />
        {field.description ?? "Enabled"}
      </label>
    );
  }
  return (
    <Input
      disabled={disabled}
      aria-invalid={invalid}
      type={field.type === "number" ? "number" : "text"}
      value={value}
      placeholder={field.hasDefault ? `Default: ${String(field.defaultValue)}` : (field.description ?? field.key)}
      onChange={(e) => onChange(e.target.value)}
      className="h-8 rounded-sm border-neutral-300 bg-neutral-100 text-xs md:text-xs dark:border-input dark:bg-input/30"
    />
  );
}

function StatusBadge({ step }: { step: Step }) {
  if (step.status === "running") return <Spinner className="size-4" />;
  if (step.status === "succeeded")
    return (
      <span className="flex items-center gap-1 text-xs text-emerald-600">
        <CircleCheck className="size-4" />
        {step.charged != null ? <CreditBadge value={step.charged} /> : "Done"}
      </span>
    );
  if (step.status === "failed") return <CircleX className="size-4 text-red-500" />;
  if (step.status === "skipped") return <span className="text-xs text-muted-foreground">Skipped</span>;
  return null;
}
