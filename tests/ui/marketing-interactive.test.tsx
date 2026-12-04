import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ExpressionDemo, ValidatorDemo } from "@/components/marketing/DemoTools";
import { ProductPreview } from "@/components/marketing/ProductPreview";
import { SimulationPreview } from "@/components/marketing/SimulationPreview";
import { SiteHeader } from "@/components/marketing/SiteHeader";

describe("SimulationPreview (real interpreter)", () => {
  it("rejects an event that no transition accepts and changes nothing", () => {
    render(<SimulationPreview />);
    expect(screen.getByTestId("sim-current-state").textContent).toBe("Draft");
    fireEvent.click(screen.getByTestId("sim-event-approve"));
    expect(screen.getByTestId("sim-current-state").textContent).toBe("Draft");
    expect(screen.getByTestId("sim-log").textContent).toContain("NO_ENABLED_TRANSITION");
  });

  it("moves through submit and approve and records the audit action", () => {
    render(<SimulationPreview />);
    fireEvent.click(screen.getByTestId("sim-event-submit"));
    expect(screen.getByTestId("sim-current-state").textContent).toBe("Submitted");
    fireEvent.click(screen.getByTestId("sim-event-approve"));
    expect(screen.getByTestId("sim-current-state").textContent).toBe("Approved");
    expect(screen.getByTestId("sim-audit-count").textContent).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "Reset the simulation" }));
    expect(screen.getByTestId("sim-current-state").textContent).toBe("Draft");
    expect(screen.getByTestId("sim-audit-count").textContent).toBe("0");
  });
});

describe("ProductPreview", () => {
  it("is labeled as a preview and switches tabs with arrow keys", () => {
    render(<ProductPreview />);
    expect(screen.getByTestId("preview-label").textContent).toMatch(/Preview/);
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(6);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(tabs[0] as HTMLElement, { key: "ArrowRight" });
    expect(screen.getAllByRole("tab")[1]?.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tabpanel").textContent).toContain("A data model you confirm");
    fireEvent.keyDown(screen.getAllByRole("tab")[1] as HTMLElement, { key: "End" });
    expect(screen.getAllByRole("tab")[5]?.getAttribute("aria-selected")).toBe("true");
  });
});

describe("demo tools", () => {
  it("runs the real validator and shows a real error when the sample is broken", () => {
    render(<ValidatorDemo />);
    expect(screen.getByTestId("validator-result").textContent).toBe("valid");
    fireEvent.click(screen.getByTestId("break-sample"));
    expect(screen.getByTestId("validator-result").textContent).toBe("1 error");
    expect(screen.getByTestId("validator-issues").textContent).toContain("MISSING_PRIMARY_KEY");
  });

  it("evaluates a rule and reports syntax errors with a position", () => {
    render(<ExpressionDemo />);
    // Amount 12000 with an empty approver breaks the rule, so the result is false.
    expect(screen.getByTestId("expression-result").textContent).toBe("false");
    fireEvent.change(screen.getByLabelText("approver"), { target: { value: "J. Rivera" } });
    expect(screen.getByTestId("expression-result").textContent).toBe("true");
    fireEvent.change(screen.getByTestId("expression-input"), { target: { value: "amount >" } });
    expect(screen.getByTestId("expression-output").textContent).toMatch(/SYNTAX_ERROR/);
    expect(screen.getByTestId("expression-output").textContent).toMatch(/Line 1, column/);
    fireEvent.change(screen.getByTestId("expression-input"), { target: { value: "missing > 1" } });
    expect(screen.getByTestId("expression-result").textContent).toBe("UNKNOWN_FIELD");
  });
});

describe("SiteHeader", () => {
  it("opens the menu drawer, traps it as a dialog and closes it with Escape", () => {
    render(<SiteHeader />);
    const toggle = screen.getByTestId("site-menu-toggle");
    fireEvent.click(toggle);
    expect(screen.getByRole("dialog", { name: "Site menu" }).getAttribute("aria-modal")).toBe("true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
