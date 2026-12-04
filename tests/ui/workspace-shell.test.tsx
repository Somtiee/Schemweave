import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Logo, LogoMark } from "@/components/brand/Logo";
import { CommandPalette, filterCommands, type Command } from "@/components/workspace/CommandPalette";
import { DevelopmentState, PageHeader } from "@/components/workspace/PageParts";
import { NavList } from "@/components/workspace/Sidebar";
import { APP_NAV_ITEMS, MOBILE_TABS } from "@/lib/nav";
import { PRIMARY_NAV, ROUTES } from "@/lib/routes";

const push = vi.fn();
vi.mock("next/navigation", () => ({ usePathname: () => "/schema", useRouter: () => ({ push }) }));
// No module is planned any more, so the component's Planned rendering is exercised by presenting /studio as planned.
vi.mock("@/lib/status", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/status")>();
  return {
    ...actual,
    primaryRowForRoute: (path: string) => {
      const row = actual.primaryRowForRoute(path);
      return path === "/studio" && row ? { ...row, status: "planned" as const } : row;
    },
  };
});
vi.mock("next-themes", () => ({ useTheme: () => ({ setTheme: vi.fn(), theme: "light" }) }));
vi.mock("@/components/workspace/WorkspaceProvider", () => ({
  useWorkspace: () => ({
    recent: [{ id: "p1", workspaceId: "w", name: "Leave requests", createdAt: "2026-01-01T00:00:00.000Z" }],
    selectProject: vi.fn(),
    activeProject: null,
    workspaces: [],
    status: "ready",
    error: null,
    reload: vi.fn(),
  }),
}));

describe("navigation model", () => {
  it("contains the 11 primary entries exactly once, each linking to a route", () => {
    const modules = APP_NAV_ITEMS.filter((n) => n.module);
    expect(modules.map((n) => n.path).sort()).toEqual(PRIMARY_NAV.map((n) => n.path).sort());
    for (const item of APP_NAV_ITEMS) expect(ROUTES.some((r) => r.path === item.path), item.path).toBe(true);
    for (const tab of MOBILE_TABS) expect(APP_NAV_ITEMS.some((n) => n.path === tab)).toBe(true);
  });

  it("marks the current page and lists every destination", () => {
    render(<NavList />);
    expect(screen.getAllByRole("link")).toHaveLength(APP_NAV_ITEMS.length);
    expect(screen.getByRole("link", { name: /Schema/ }).getAttribute("aria-current")).toBe("page");
    expect(screen.getAllByRole("link").filter((l) => l.getAttribute("aria-current") === "page")).toHaveLength(1);
  });

  it("keeps accessible names when collapsed to icons", () => {
    render(<NavList collapsed />);
    expect(screen.getByRole("link", { name: "Validation center" }).getAttribute("title")).toBe("Validation center");
  });
});

describe("command palette", () => {
  const commands: Command[] = [
    { id: "a", group: "Go to", label: "Schema", hint: "WeaveSchema", run: vi.fn() },
    { id: "b", group: "Projects", label: "Open project: Leave requests", run: vi.fn() },
  ];

  it("filters by every word of the query", () => {
    expect(filterCommands(commands, "").length).toBe(2);
    expect(filterCommands(commands, "leave proj").map((c) => c.id)).toEqual(["b"]);
    expect(filterCommands(commands, "weaveschema").map((c) => c.id)).toEqual(["a"]);
    expect(filterCommands(commands, "zzz")).toEqual([]);
  });

  it("is a combobox over a listbox that navigates with the keyboard", () => {
    push.mockClear();
    const onClose = vi.fn();
    render(<CommandPalette open onClose={onClose} />);
    const input = screen.getByRole("combobox");
    expect(screen.getByRole("listbox")).toBeTruthy();
    fireEvent.change(input, { target: { value: "validation" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(input.getAttribute("aria-activedescendant")).toBe(screen.getAllByRole("option")[0]?.id);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(push).toHaveBeenCalledWith("/guard");
    expect(onClose).toHaveBeenCalled();
  });

  it("finds a project by name and says when nothing matches", () => {
    render(<CommandPalette open onClose={() => {}} />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "leave" } });
    expect(screen.getAllByRole("option")[0]?.textContent).toContain("Leave requests");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "qqqq" } });
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.getByRole("listbox").textContent).toContain("Nothing matches");
  });

  it("closes with Escape", () => {
    const onClose = vi.fn();
    render(<CommandPalette open onClose={onClose} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});

describe("brand", () => {
  it("hides the decorative mark from assistive technology and names the logo", () => {
    const { container } = render(<LogoMark />);
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    render(<Logo />);
    expect(screen.getByText("SCHEMWEAVE")).toBeTruthy();
  });

  it("gives the mark a name when asked", () => {
    render(<LogoMark title="SCHEMWEAVE mark" />);
    expect(screen.getByRole("img", { name: "SCHEMWEAVE mark" })).toBeTruthy();
  });
});

describe("page parts", () => {
  it("shows the label Planned for a planned module and lists requirement ids", () => {
    render(
      <>
        <PageHeader path="/studio" description="d" />
        <DevelopmentState path="/studio" exists={[]} planned={["Generating forms"]} />
      </>,
    );
    expect(screen.getByTestId("planned-label").textContent).toBe("Planned");
    expect(screen.getByTestId("development-state").textContent).toContain("SW-STUDIO-018");
    expect(screen.getByTestId("development-state").textContent).toContain("Nothing in this area works yet.");
  });

  it("shows In progress for a partly built module", () => {
    // WeaveGuard is still in-progress (Phase 05 verified WeaveFlow, the previous example).
    render(<PageHeader path="/guard" description="d" />);
    expect(screen.getByTestId("status-label").textContent).toBe("In progress");
  });
});
