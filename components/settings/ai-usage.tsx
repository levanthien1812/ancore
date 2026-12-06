"use client";

import { Sparkles } from "lucide-react";
import { aiFeatureLabels, freeLearning, type AIFeatureName } from "@/lib/ai-usage/contract";
import { useAIUsage } from "@/lib/hooks/use-ai-usage";
import { Button } from "@/components/ui/button";
import { AICreditBadge } from "@/components/shared/ai-credit-badge";

export function AIUsage() {
  const { data, isError, refetch } = useAIUsage();
  if (isError) return <Button type="button" variant="outline" onClick={() => void refetch()}>Retry loading AI usage</Button>;
  if (!data) return <p role="status">Loading AI usage…</p>;
  return (
    <section className="space-y-4 rounded-xl border p-4" aria-label="AI Usage">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><Sparkles size={18} /> AI Usage</h2>
      <div>
        <div role="status">
          <AICreditBadge
            kind="balance"
            credits={data.remaining}
            allowance={data.allowance}
            warning={data.warning}
          />
          {data.warning && data.mode === "SOFT_LIMIT" && (
            <p className="text-sm font-medium">AI actions can still run.</p>
          )}
        </div>
        <p className="text-sm text-muted-foreground">{data.used} used{data.reserved ? ` · ${data.reserved} in progress` : ""}</p>
        <progress className="mt-2 w-full accent-primary" aria-label="Daily AI credits used"
          value={Math.min(data.used, Math.max(1, data.allowance))} max={Math.max(1, data.allowance)} />
        <p className="text-sm">Resets {new Date(data.resetAt).toLocaleString()}</p>
      </div>
      {data.mode === "MONITOR_ONLY" && <p className="text-sm">Your allowance is tracked for reference.</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead><tr><th scope="col">Feature</th><th scope="col">Cost</th><th scope="col">Used today</th></tr></thead>
          <tbody>
            {(Object.keys(aiFeatureLabels) as AIFeatureName[]).map((feature) => (
              <tr key={feature} className="border-t">
                <th scope="row" className="py-2 pr-2 font-normal">{aiFeatureLabels[feature]}</th>
                <td className="pr-2">
                  <AICreditBadge
                    kind="cost"
                    credits={data.costs[feature]}
                    unit={feature === "QUIZ_GENERATION" ? "per 10 words" : undefined}
                  />
                </td>
                <td>{data.breakdown[feature] ?? 0}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-muted-foreground">{freeLearning}</p>
    </section>
  );
}
