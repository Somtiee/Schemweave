"use client";

import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { CornerDownLeft, Search } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { APP_NAV_ITEMS } from "@/lib/nav";
import { useWorkspace } from "./WorkspaceProvider";

export interface Command {
  id: string;
  group: "Go to" | "Projects" | "Actions";
  label: string;
  hint?: string;
  run: () => void;
}

/** Pure filter: every word of the query must appear in the label, hint or group. */
export function filterCommands(commands: Command[], query: string): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return commands;
  return commands.filter((c) => {
    const hay = `${c.label} ${c.hint ?? ""} ${c.group}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** Command palette and global project search. A combobox over a listbox, opened with Ctrl or Cmd plus K. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { setTheme } = useTheme();
  const { recent, selectProject } = useWorkspace();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const commands = useMemo<Command[]>(() => {
    const go = (path: string) => () => router.push(path);
    return [
      ...recent.map((p): Command => ({
        id: `project-${p.id}`,
        group: "Projects",
        label: `Open project: ${p.name}`,
        hint: "project",
        run: () => {
          selectProject(p.id);
          router.push("/workspace");
        },
      })),
      ...APP_NAV_ITEMS.map((n): Command => ({ id: `go-${n.path}`, group: "Go to", label: n.label, hint: n.module, run: go(n.path) })),
      { id: "act-new", group: "Actions", label: "Create a new project", run: go("/projects/new") },
      { id: "act-light", group: "Actions", label: "Use the light theme", run: () => setTheme("light") },
      { id: "act-dark", group: "Actions", label: "Use the dark theme", run: () => setTheme("dark") },
      { id: "act-system", group: "Actions", label: "Follow the system theme", run: () => setTheme("system") },
    ];
  }, [recent, router, selectProject, setTheme]);

  const results = filterCommands(commands, query);
  const current = Math.min(active, Math.max(results.length - 1, 0));

  const finish = (command: Command | undefined) => {
    if (!command) return;
    onClose();
    setQuery("");
    setActive(0);
    command.run();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((current + 1) % Math.max(results.length, 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((current - 1 + results.length) % Math.max(results.length, 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      finish(results[current]);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        onClose();
        setQuery("");
        setActive(0);
      }}
      label="Command palette"
      className="p-0 sm:max-w-xl"
    >
      <div className="flex items-center gap-2 border-b border-border px-4">
        <Search className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
        <input
          ref={inputRef}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={results[current] ? `${listId}-${results[current]!.id}` : undefined}
          aria-label="Search projects, pages and actions"
          placeholder="Search projects, pages and actions"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          data-testid="palette-input"
          className="min-h-12 w-full bg-transparent text-sm text-fg placeholder:text-muted"
        />
      </div>
      <ul id={listId} role="listbox" aria-label="Results" className="max-h-80 overflow-y-auto p-2" data-testid="palette-results">
        {results.length === 0 ? (
          <li role="presentation" className="px-3 py-6 text-center text-sm text-muted">
            Nothing matches “{query}”.
          </li>
        ) : null}
        {results.map((c, i) => {
          const header = i === 0 || results[i - 1]!.group !== c.group;
          return (
            <li key={c.id} role="presentation">
              {header ? <p className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wider text-muted">{c.group}</p> : null}
              <div
                id={`${listId}-${c.id}`}
                role="option"
                aria-selected={i === current}
                onMouseMove={() => setActive(i)}
                onClick={() => finish(c)}
                className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-3 text-sm ${i === current ? "bg-primary-soft text-primary" : "text-fg"}`}
              >
                <span className="min-w-0 flex-1 truncate">{c.label}</span>
                {c.hint && c.group === "Go to" ? <span className="font-mono text-[11px] text-muted">{c.hint}</span> : null}
                {i === current ? <CornerDownLeft className="h-3.5 w-3.5" aria-hidden="true" /> : null}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="border-t border-border px-4 py-2 text-xs text-muted">Arrow keys to move, Enter to choose, Esc to close.</p>
    </Modal>
  );
}
