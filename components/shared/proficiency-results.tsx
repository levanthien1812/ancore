import { MasteryLevel } from "@prisma/client";
import { cn } from "@/lib/utils";

export type ProficiencyResult = {
  id: string;
  word: string;
  before: MasteryLevel;
  after: MasteryLevel;
};

const levels = [
  MasteryLevel.New,
  MasteryLevel.Learning,
  MasteryLevel.Familiar,
  MasteryLevel.Mastered,
];

const outcomes = [
  { label: "Dropped", style: "bg-rose-50 text-rose-900" },
  { label: "Unchanged", style: "bg-amber-50 text-amber-950" },
  { label: "Improved", style: "bg-emerald-50 text-emerald-900" },
];

export default function ProficiencyResults({ results }: { results: ProficiencyResult[] }) {
  const rows = results
    .map((result) => ({
      ...result,
      outcome: Math.sign(levels.indexOf(result.after) - levels.indexOf(result.before)) + 1,
    }))
    .sort((a, b) => a.outcome - b.outcome);

  return (
    <ul className="max-h-44 space-y-1.5 overflow-y-auto rounded-xl bg-white p-2 text-sm">
      {rows.map(({ id, word, before, after, outcome }) => (
        <li
          key={id}
          className={cn(
            "flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg px-3 py-2 text-left",
            outcomes[outcome].style,
          )}
        >
          <span className="min-w-0 wrap-break-word font-semibold">{word}</span>
          <span className="text-right">
            {before} → {after}
            <span className="block text-xs font-semibold">{outcomes[outcome].label}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
