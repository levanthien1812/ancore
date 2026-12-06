"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import { useCallback, useRef } from "react";
import { readAIUsage, readAIUsageStatistics } from "@/lib/actions/ai-usage.actions";
import { creditShortfallMessage, untilNextUtcDay, type AICreditShortfall, type AIFeatureName } from "@/lib/ai-usage/contract";
import type { AIUsageRange } from "@/lib/ai-usage/statistics-contract";

const aiUsageKey = (userId?: string) => ["ai-usage", userId] as const;
export const aiUsageStatisticsKey = (userId?: string) => [...aiUsageKey(userId), "statistics"] as const;

export function useAIUsage() {
  const { data: session } = useSession();
  const userId = session?.user?.id;
  const query = useQuery({
    queryKey: aiUsageKey(userId),
    enabled: !!userId,
    queryFn: async () => {
      const result = await readAIUsage();
      if (!result.success) throw new Error(result.message);
      return result.data;
    },
    staleTime: 30_000,
    refetchOnWindowFocus: "always",
    refetchInterval: ({ state }) => state.data
      ? Math.max(1000, new Date(state.data.resetAt).getTime() - Date.now() + 500)
      : false,
  });
  const client = useQueryClient();
  const refresh = useCallback(() => client.invalidateQueries({ queryKey: aiUsageKey(userId) }), [client, userId]);
  return { ...query, refresh };
}

export function useAIUsageStatistics(range: AIUsageRange) {
  const { data: session } = useSession();
  const userId = session?.user?.id;
  return useQuery({
    queryKey: [...aiUsageStatisticsKey(userId), range],
    enabled: !!userId,
    queryFn: async () => {
      const result = await readAIUsageStatistics(range);
      if (!result.success) throw new Error(result.message);
      return result.data;
    },
    staleTime: 30_000,
    refetchOnWindowFocus: "always",
    refetchInterval: ({ state }) => state.data
      ? Math.max(1000, new Date(state.data.resetAt).getTime() - Date.now() + 500)
      : untilNextUtcDay(),
  });
}

type ActionResult<T> = { success: true; data: T } | { success: false; code: string; message: string; details?: AICreditShortfall };

export function useAIOperation(feature: AIFeatureName) {
  const usage = useAIUsage();
  const { refresh } = usage;
  const request = useRef<{ input: string; key: string } | null>(null);
  const run = useCallback(async <T,>(input: unknown, action: (key: string) => Promise<ActionResult<T>>) => {
    const serialized = JSON.stringify(input);
    const key = request.current?.input === serialized ? request.current.key : crypto.randomUUID();
    request.current = { input: serialized, key };
    try {
      const result = await action(key);
      if (result.success || !["AI_BUSY", "AI_UNAVAILABLE"].includes(result.code)) {
        if (request.current?.key === key) request.current = null;
      }
      if (!result.success) throw new Error(result.details ? creditShortfallMessage(result.details, feature) : result.message);
      return result.data;
    } finally {
      void refresh();
    }
  }, [feature, refresh]);
  const cost = usage.data?.costs[feature];
  return { run, cost, remaining: usage.data?.remaining, warning: usage.data?.warning };
}
