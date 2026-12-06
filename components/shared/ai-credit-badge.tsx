import { Coins, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type AICreditBadgeProps = {
  credits?: number;
  className?: string;
} & (
  | { kind: "cost"; unit?: string }
  | { kind: "balance"; allowance?: number; warning?: boolean }
);

export function AICreditBadge({ credits, className, ...props }: AICreditBadgeProps) {
  if (credits === undefined) return null;

  const quantity = `${credits} ${credits === 1 ? "credit" : "credits"}`;

  if (props.kind === "cost") {
    return (
      <Badge
        variant="outline"
        className={cn(
          "border-violet-200 bg-violet-100 px-2.5 font-semibold text-violet-800 tabular-nums dark:border-violet-500/40 dark:bg-violet-500/20 dark:text-violet-100",
          className,
        )}
      >
        <Coins aria-hidden="true" />
        {quantity}{props.unit && ` ${props.unit}`}
      </Badge>
    );
  }

  return (
    <Badge
      variant="outline"
      className={cn(
        "max-w-full flex-wrap px-2.5 py-1 text-center font-semibold whitespace-normal tabular-nums",
        props.warning
          ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-100"
          : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-100",
        className,
      )}
    >
      <Wallet aria-hidden="true" />
      <span>
        {props.allowance === undefined
          ? `${quantity} left`
          : `${credits} of ${props.allowance} daily credits remaining`}
      </span>
      {props.warning && (
        <span className="font-medium">· Daily allowance reached</span>
      )}
    </Badge>
  );
}
