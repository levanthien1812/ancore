"use client";

import { useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  BookOpen,
  Layers,
  Lightbulb,
  MessageCircle,
  Sparkles,
  WandSparkles,
} from "lucide-react";
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
} from "@/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import Settings from "@/components/settings/settings";
import type { AIUsageSummary } from "@/lib/ai-usage/contract";
import {
  aiUsageRanges,
  formatUsageDay,
  isAIUsageRange,
  remainingCreditColor,
  usageFeatures,
  type AIUsageRange,
  type AIUsageStatistics,
  type UsageFeature,
} from "@/lib/ai-usage/statistics-contract";
import { useAIUsage, useAIUsageStatistics } from "@/lib/hooks/use-ai-usage";
import { cn } from "@/lib/utils";

const featureIcons = {
  WORD_AUTOFILL: WandSparkles,
  WORD_ENRICHMENT: BookOpen,
  REVIEW_HINT: Lightbulb,
  QUIZ_GENERATION: Sparkles,
  TALK_RESPONSE: MessageCircle,
  DISTRACTOR_GENERATION: Layers,
} satisfies Record<UsageFeature, typeof Sparkles>;

const whole = new Intl.NumberFormat();
const decimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const chartConfig = {
  used: { label: "Credits used", color: "var(--color-violet-500)" },
  allowance: { label: "Daily allowance", color: "var(--muted-foreground)" },
};

function UsageCard({
  title,
  className,
  action,
  children,
}: {
  title: string;
  className?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className={cn("min-w-0 gap-3 rounded-2xl shadow-none", className)}>
      <CardHeader>
        <p className="text-lg sm:text-xl font-bold text-primary">{title}</p>
        {action && <CardAction>{action}</CardAction>}
      </CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  );
}

function Metrics({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {items.map(({ label, value }) => (
        <div key={label} className="min-w-0 rounded-lg bg-muted/55 p-2.5">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="mt-0.5 text-sm font-semibold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function LoadingOrError({
  failed,
  retry,
}: {
  failed: boolean;
  retry: () => void;
}) {
  return failed ? (
    <div role="alert" className="space-y-2 text-sm">
      <p>AI usage couldn’t be loaded.</p>
      <Button type="button" size="sm" variant="outline" onClick={retry}>
        Try again
      </Button>
    </div>
  ) : (
    <div aria-label="Loading AI usage" aria-busy="true" className="space-y-2">
      <Skeleton className="h-20 w-full" />
      <Skeleton className="h-5 w-2/3" />
    </div>
  );
}

function AISettingsLink() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="link"
          className="h-auto px-0 py-1 text-xs"
        >
          AI Usage settings{" "}
          <ArrowUpRight className="size-3" aria-hidden="true" />
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} className="sm:max-w-[960px]">
        <DialogTitle>Account Settings</DialogTitle>
        <Settings initialSection="ai-usage" />
      </DialogContent>
    </Dialog>
  );
}

function DailyOverview({ data }: { data: AIUsageSummary }) {
  const { remaining, allowance, used, reserved } = data;
  const percent = allowance ? (100 * remaining) / allowance : 0;
  const color = remainingCreditColor(remaining, allowance);
  const usedPercent = allowance
    ? `${decimal.format((100 * used) / allowance)}%`
    : "—";

  return (
    <>
      <div className="flex flex-wrap items-center gap-4">
        <div
          className="grid size-24 shrink-0 place-items-center rounded-full p-2"
          style={{
            background: `conic-gradient(${color} ${percent}%, var(--muted) 0)`,
          }}
          role="img"
          aria-label={`${whole.format(remaining)} credits available (${decimal.format(percent)}% of daily allowance)`}
        >
          <div
            className="grid size-full content-center rounded-full bg-card text-center"
            aria-hidden="true"
          >
            <span className="text-xl font-semibold tabular-nums">
              {whole.format(remaining)}
            </span>
            <span className="text-xs text-muted-foreground">credits left</span>
          </div>
        </div>
        <dl className="grid min-w-28 flex-1 gap-1 text-sm">
          {[
            ["Daily allowance", whole.format(allowance)],
            ["Credits used", whole.format(used)],
            ["Usage", usedPercent],
            ...(reserved ? [["In progress", whole.format(reserved)]] : []),
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-2">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-medium tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <p className="text-xs text-muted-foreground">
        Resets{" "}
        <time dateTime={data.resetAt}>
          {new Date(data.resetAt).toLocaleString(undefined, {
            dateStyle: "medium",
            timeStyle: "short",
          })}
        </time>
        {" local time"}.
      </p>
    </>
  );
}

function FeatureBreakdown({
  features,
}: {
  features: AIUsageStatistics["today"];
}) {
  const total = features.reduce((sum, feature) => sum + feature.credits, 0);
  const consumed = features.filter((item) => item.credits > 0);
  if (!total && !features.some((feature) => feature.generations > 0)) {
    return (
      <p className="rounded-lg bg-muted/55 p-4 text-sm text-muted-foreground">
        No AI credits used today. Your feature breakdown will appear here as you
        use AI.
      </p>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      {total > 0 ? (
        <div className="relative mx-auto size-36 shrink-0">
          <ChartContainer
            config={{ credits: { label: "Credits used" } }}
            className="size-full aspect-square"
          >
            <PieChart accessibilityLayer>
              <ChartTooltip content={<ChartTooltipContent hideLabel />} />
              <Pie
                data={consumed}
                dataKey="credits"
                nameKey="label"
                innerRadius="68%"
                outerRadius="94%"
                strokeWidth={0}
                isAnimationActive={false}
              >
                {consumed.map(({ feature, color }) => (
                  <Cell key={feature} fill={color} />
                ))}
              </Pie>
            </PieChart>
          </ChartContainer>
          <div className="pointer-events-none absolute inset-0 grid content-center text-center">
            <span className="text-xl font-semibold tabular-nums">
              {whole.format(total)}
            </span>
            <span className="text-xs text-muted-foreground">credits used</span>
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No credits used today.</p>
      )}
      <ul className="grid min-w-[min(100%,13rem)] flex-1 gap-x-3 gap-y-2 sm:grid-cols-2 xl:grid-cols-3">
        {features.map(({ feature, label, color, credits, generations }) => {
          const Icon = featureIcons[feature];
          return (
            <li
              key={feature}
              className="flex min-w-0 items-start gap-2 text-sm"
            >
              <Icon
                className="mt-0.5 size-4 shrink-0"
                style={{ color }}
                aria-hidden="true"
              />
              <div>
                <p className="font-medium">{label}</p>
                <p className="text-xs text-muted-foreground">
                  {whole.format(generations)} generated ·{" "}
                  {whole.format(credits)} credits
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function UsageHistory({
  days,
  history,
}: Pick<AIUsageStatistics, "days" | "history">) {
  return (
    <>
      <ChartContainer
        config={chartConfig}
        className="h-52 w-full aspect-auto sm:h-60"
      >
        <ComposedChart
          data={days}
          accessibilityLayer
          margin={{ left: 0, right: 12, top: 8 }}
        >
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={(date: string) => formatUsageDay(date)}
            minTickGap={12}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            width={38}
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
            domain={[0, (max: number) => Math.max(1, max)]}
          />
          <ChartTooltip
            content={({ active, label }) => {
              const day = active && days.find(({ date }) => date === label);
              if (!day) return null;
              return (
                <div className="space-y-0.5 rounded-lg border bg-background px-3 py-2 text-xs shadow-sm">
                  <p className="font-semibold">
                    {formatUsageDay(day.date, true)} · UTC
                  </p>
                  <p>Credits used {whole.format(day.used)}</p>
                  <p>
                    Daily allowance{" "}
                    {day.allowance === null
                      ? "unavailable"
                      : whole.format(day.allowance)}
                  </p>
                  <p>Generations {whole.format(day.generations)}</p>
                </div>
              );
            }}
          />
          <Bar
            dataKey="used"
            fill="var(--color-used)"
            radius={[3, 3, 0, 0]}
            maxBarSize={36}
            isAnimationActive={false}
          />
          <Line
            dataKey="allowance"
            type="step"
            stroke="var(--color-allowance)"
            strokeDasharray="5 4"
            strokeWidth={1.5}
            dot={{ r: 2 }}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ChartContainer>
      {history.used === 0 && (
        <p className="text-sm text-muted-foreground">
          No credits used in this period.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        <span
          className="mr-1.5 inline-block w-5 align-middle border-t-2 border-dashed"
          aria-hidden="true"
        />
        Daily allowance · Days follow the UTC quota reset.
        {history.unknownAllowanceDays > 0 &&
          " Gaps mark days without a recorded allowance."}
      </p>
      <Metrics
        items={[
          { label: "Total credits used", value: whole.format(history.used) },
          { label: "Daily average", value: decimal.format(history.average) },
          { label: "Daily peak", value: whole.format(history.peak) },
          {
            label: "Successful generations",
            value: whole.format(history.generations),
          },
          {
            label: "Most used feature",
            value: history.topFeature
              ? usageFeatures[history.topFeature].label
              : "—",
          },
          {
            label: "Days at allowance",
            value: whole.format(history.limitDays),
          },
        ]}
      />
    </>
  );
}

function Efficiency({
  data,
  range,
}: {
  data: AIUsageStatistics["efficiency"];
  range: AIUsageRange;
}) {
  return (
    <>
      <p className="text-xs text-muted-foreground">Last {range} days</p>
      <Metrics
        items={[
          {
            label: "Credits saved",
            value:
              data.creditsSaved === null
                ? "—"
                : whole.format(data.creditsSaved),
          },
          { label: "Cache hits", value: whole.format(data.cacheHits) },
          {
            label: "Words without AI autofill",
            value:
              data.nonAIWordPercent === null
                ? "—"
                : `${decimal.format(data.nonAIWordPercent)}%`,
          },
        ]}
      />
      {data.unpricedCacheHits > 0 && (
        <p className="text-xs text-muted-foreground">
          The original credit price is unavailable for{" "}
          {whole.format(data.unpricedCacheHits)} of these cache hits.
        </p>
      )}
      {data.nonAIWordPercent === null ? (
        <p className="text-sm text-muted-foreground">
          No saved words were added in this period.
        </p>
      ) : (
        <div className="space-y-2">
          <h4 className="text-sm font-medium">Word creation methods</h4>
          <div
            className="flex h-2.5 overflow-hidden rounded-full bg-muted"
            aria-hidden="true"
          >
            {data.words.map(({ method, percent, color }) => (
              <span
                key={method}
                style={{ width: `${percent}%`, backgroundColor: color }}
              />
            ))}
          </div>
          <ul className="space-y-1 text-xs">
            {data.words.map(({ method, label, color, count, percent }) => (
              <li
                key={method}
                className="flex items-center justify-between gap-2"
              >
                <span className="flex items-center gap-1.5">
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: color }}
                    aria-hidden="true"
                  />
                  {label}
                </span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {whole.format(count)} · {decimal.format(percent)}%
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            Uses the source saved with each word. Some older words were assigned
            the Cambridge source. Words added without AI autofill can still use
            AI enrichment.
          </p>
        </div>
      )}
    </>
  );
}

export function AIUsageDashboard() {
  const [range, setRange] = useState<AIUsageRange>(7);
  const usage = useAIUsage();
  const statistics = useAIUsageStatistics(range);
  const overviewFallback = (
    <LoadingOrError failed={usage.isError} retry={() => void usage.refetch()} />
  );
  const statisticsFallback = (
    <LoadingOrError
      failed={statistics.isError}
      retry={() => void statistics.refetch()}
    />
  );

  return (
    <section
      aria-labelledby="dashboard-ai-usage"
      className="mt-4 space-y-2 rounded-2xl sm:mt-6 sm:space-y-3 dark:bg-background dark:p-2 sm:dark:p-3"
    >
      <h2
        id="dashboard-ai-usage"
        className="flex items-center gap-2 text-xl font-semibold text-foreground"
      >
        <Sparkles className="size-4 text-violet-500" aria-hidden="true" /> AI
        Usage
      </h2>
      <div className="grid gap-2 sm:gap-4 lg:grid-cols-12">
        <UsageCard
          title="Today’s credits"
          className="lg:col-span-4"
          action={<AISettingsLink />}
        >
          {usage.data ? <DailyOverview data={usage.data} /> : overviewFallback}
        </UsageCard>
        <UsageCard title="Today by feature" className="lg:col-span-8">
          {statistics.data ? (
            <FeatureBreakdown features={statistics.data.today} />
          ) : (
            statisticsFallback
          )}
        </UsageCard>
        <UsageCard
          title="Usage history"
          className="lg:col-span-8"
          action={
            <Select
              value={String(range)}
              onValueChange={(value) => {
                const next = Number(value);
                if (isAIUsageRange(next)) setRange(next);
              }}
            >
              <SelectTrigger size="sm" aria-label="AI usage period">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {aiUsageRanges.map((value) => (
                  <SelectItem key={value} value={String(value)}>
                    Last {value} days
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        >
          {statistics.data ? (
            <UsageHistory
              days={statistics.data.days}
              history={statistics.data.history}
            />
          ) : (
            statisticsFallback
          )}
        </UsageCard>
        <UsageCard title="AI efficiency" className="lg:col-span-4">
          {statistics.data ? (
            <Efficiency data={statistics.data.efficiency} range={range} />
          ) : (
            statisticsFallback
          )}
        </UsageCard>
      </div>
    </section>
  );
}
