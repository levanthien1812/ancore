"use client";

import { useId } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Checkbox } from "./checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

type MultiSelectProps<T extends string> = {
  label: string;
  placeholder: string;
  options: readonly { value: T; label: string }[];
  selected: readonly T[];
  onChange: (selected: T[]) => void;
  className?: string;
};

export function MultiSelect<T extends string>({
  label,
  placeholder,
  options,
  selected,
  onChange,
  className,
}: MultiSelectProps<T>) {
  const id = useId();
  const single =
    selected.length === 1 &&
    options.find((option) => option.value === selected[0]);
  const display = single
    ? single.label
    : selected.length
      ? `${label} (${selected.length})`
      : placeholder;

  return (
    <Popover>
      <PopoverTrigger
        type="button"
        aria-label={`${label}: ${display}`}
        className={cn(
          "flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-input bg-white px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
          !selected.length && "text-muted-foreground",
          className,
        )}
      >
        <span className="truncate">{display}</span>
        <ChevronDown
          aria-hidden="true"
          className="size-4 shrink-0 opacity-50"
        />
      </PopoverTrigger>
      <PopoverContent
        aria-label={label}
        align="start"
        className="max-h-(--radix-popover-content-available-height) w-(--radix-popover-trigger-width) min-w-44 overflow-y-auto p-1"
      >
        {options.map((option) => {
          const optionId = `${id}-${option.value}`;
          return (
            <div
              key={option.value}
              className="flex min-h-9 items-center gap-2 rounded-sm px-2 hover:bg-accent"
            >
              <Checkbox
                id={optionId}
                checked={selected.includes(option.value)}
                onCheckedChange={(checked) =>
                  onChange(
                    options
                      .filter(({ value }) =>
                        value === option.value
                          ? checked === true
                          : selected.includes(value),
                      )
                      .map(({ value }) => value),
                  )
                }
              />
              <label
                htmlFor={optionId}
                className="flex-1 cursor-pointer py-1 text-sm"
              >
                {option.label}
              </label>
            </div>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}
