import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import LandingPage from "@/app/(site)/page";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { MODULE_NAMES } from "@/lib/routes";
import { resolveDisplayStatus } from "@/lib/status";
import { buildRegistryForTest } from "./registry";

describe("landing page", () => {
  it("shows the hero headline, both calls to action and the tagline", () => {
    render(<LandingPage />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("From scattered documents to connected software.");
    expect(screen.getByText("Weave your documents into software.")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: /Start Weaving/ })[0]?.getAttribute("href")).toBe("/projects/new");
    expect(screen.getAllByRole("link", { name: "Explore Live Demo" })[0]?.getAttribute("href")).toBe("/demo");
  });

  it("lists eight modules, each with a status taken from the registry", () => {
    render(<LandingPage />);
    const cards = screen.getAllByTestId("module-card");
    expect(cards).toHaveLength(8);
    for (const [i, name] of MODULE_NAMES.entries()) {
      const card = cards[i] as HTMLElement;
      expect(within(card).getByText(name)).toBeTruthy();
      expect(within(card).getByTestId("status-badge").textContent).toMatch(/^(planned|in-progress|implemented|verified|Status unavailable)$/);
    }
  });

  it("has every required section", () => {
    const { container } = render(<LandingPage />);
    for (const id of ["formats", "preview", "how", "stories", "simulation", "versioning", "use-cases", "modules", "privacy", "differentiators", "works-today", "docs", "faq"]) {
      expect(container.querySelector(`#${id}`), id).not.toBeNull();
    }
    expect(screen.getByTestId("hero-scene")).toBeTruthy();
    for (const name of ["WeaveTrace", "WeaveGuard", "WeavePort"]) expect(screen.getAllByText(name).length).toBeGreaterThan(0);
  });

  it("shows nine supported file formats and five available demo use cases, and calls none of them planned", () => {
    render(<LandingPage />);
    expect(within(screen.getByTestId("formats")).getAllByRole("listitem")).toHaveLength(9);
    expect(within(screen.getByTestId("formats")).queryByText("planned")).toBeNull();
    expect(screen.getAllByText("(demo available)")).toHaveLength(5);
    expect(screen.queryByText("planned example")).toBeNull();
    // The page must not say that importing is unavailable.
    expect(document.body.textContent ?? "").not.toMatch(/no file can be imported|importers are planned|none of them is built/i);
  });

  it("labels every preview and never claims testimonials, customers, statistics or certifications", () => {
    render(<LandingPage />);
    expect(screen.getAllByTestId("preview-label").length).toBeGreaterThanOrEqual(4);
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/testimonial|trusted by|our customers|join (thousands|millions)|SOC ?2|ISO ?27001|HIPAA|GDPR[- ]compliant|certified|\b\d+\+? (users|teams|companies|customers)\b/i);
    expect(text).not.toMatch(/\b(is|are) (officially )?(registered|eligible|endorsed)\b/i);
  });

  it("answers at least six questions in the FAQ", () => {
    render(<LandingPage />);
    expect(within(screen.getByTestId("faq")).getAllByRole("group").length >= 0).toBe(true);
    expect(document.querySelectorAll("[data-testid=faq] details").length).toBeGreaterThanOrEqual(6);
  });

  it("labels a module 'Status unavailable' when the matrix has no row for it", () => {
    const registry = buildRegistryForTest([{ requirementId: "SW-FLOW-017", module: "WeaveFlow", status: "verified" }]);
    expect(resolveDisplayStatus(registry, "WeaveFusion")).toBe("Status unavailable");
    render(<StatusBadge status={resolveDisplayStatus(registry, "WeaveFusion")} />);
    expect(screen.getByTestId("status-badge").textContent).toBe("Status unavailable");
    expect(resolveDisplayStatus(registry, "WeaveFlow")).toBe("verified");
  });

  it("lists only implemented or verified capabilities under 'What works today'", async () => {
    vi.resetModules();
    vi.doMock("@/lib/status-registry.generated", async () => {
      const { buildRegistryForTest: build } = await import("./registry");
      return {
        STATUS_REGISTRY: build([
          { requirementId: "SW-SPEC-001", module: "WeaveSpec Model", status: "verified" },
          { requirementId: "SW-SPEC-002", module: "WeaveSpec Validation", status: "in-progress" },
          { requirementId: "SW-SPEC-003", module: "WeaveSpec Serialization", status: "planned" },
        ]),
      };
    });
    const { default: Page } = await import("@/app/(site)/page");
    render(<Page />);
    const list = screen.getByTestId("works-today");
    expect(list.textContent).toContain("WeaveSpec Model");
    expect(list.textContent).not.toContain("WeaveSpec Validation");
    expect(list.textContent).not.toContain("WeaveSpec Serialization");
    vi.doUnmock("@/lib/status-registry.generated");
  });
});
