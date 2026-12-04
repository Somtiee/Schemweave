"use client";

import { useTheme } from "next-themes";
import { useState, useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";

export const THEME_OPTIONS = ["light", "dark", "system"] as const;
export type ThemeOption = (typeof THEME_OPTIONS)[number];
export const THEME_STORAGE_KEY = "theme";

const noopSubscribe = () => () => {};

function isThemeOption(value: unknown): value is ThemeOption {
  return value === "light" || value === "dark" || value === "system";
}

/** Light, dark or system. The theme applies immediately even when it cannot be saved. */
export function ThemeToggle({ testIdPrefix = "theme" }: { testIdPrefix?: string } = {}) {
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const [saveFailed, setSaveFailed] = useState(false);
  const selected: ThemeOption = mounted && isThemeOption(theme) ? theme : "system";

  const choose = (option: ThemeOption) => {
    setTheme(option);
    let saved = false;
    try {
      saved = window.localStorage.getItem(THEME_STORAGE_KEY) === option;
    } catch {
      saved = false;
    }
    setSaveFailed(!saved);
  };

  return (
    <div className="flex items-center gap-2">
      <div role="group" aria-label="Theme" className="inline-flex overflow-hidden rounded-md border border-border">
        {THEME_OPTIONS.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={selected === option}
            data-testid={`${testIdPrefix}-${option}`}
            onClick={() => choose(option)}
            className={cn(
              "min-h-10 px-3 text-sm capitalize",
              selected === option ? "bg-primary text-primary-fg" : "bg-bg text-fg hover:bg-border",
            )}
          >
            {option}
          </button>
        ))}
      </div>
      {saveFailed ? (
        <span role="status" className="text-sm text-danger">
          The theme selection could not be saved.
        </span>
      ) : null}
    </div>
  );
}
