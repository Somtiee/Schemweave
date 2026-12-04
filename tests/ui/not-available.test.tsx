import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NotAvailableControl } from "@/components/shared/NotAvailableControl";

describe("NotAvailableControl", () => {
  it("is labeled 'Not available', has no click handler and sends no request when clicked", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const xhr = vi.spyOn(XMLHttpRequest.prototype, "open");
    const { container } = render(<NotAvailableControl label="Cloud sync" />);
    const button = screen.getByTestId("not-available-control");
    expect(button.textContent).toBe("Not available");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.closest("form")).toBeNull();
    const before = container.innerHTML;
    fireEvent.click(button);
    fireEvent.keyDown(button, { key: "Enter" });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(xhr).not.toHaveBeenCalled();
    expect(container.innerHTML).toBe(before);
    vi.unstubAllGlobals();
  });
});
