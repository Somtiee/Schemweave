import { fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "next-themes";
import { describe, expect, it, vi } from "vitest";
import { ThemeToggle } from "@/components/shell/ThemeToggle";

function renderToggle() {
  return render(
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem storageKey="theme">
      <ThemeToggle />
    </ThemeProvider>,
  );
}

describe("ThemeToggle", () => {
  it("offers exactly light, dark and system and marks the selected option", () => {
    renderToggle();
    expect(screen.getAllByRole("button")).toHaveLength(3);
    fireEvent.click(screen.getByTestId("theme-dark"));
    expect(screen.getByTestId("theme-dark").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("theme-light").getAttribute("aria-pressed")).toBe("false");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem("theme")).toBe("dark");
  });

  it("applies the theme for the session and says it could not be saved when storage writes fail", () => {
    vi.spyOn(Object.getPrototypeOf(window.localStorage) as Storage, "setItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    renderToggle();
    fireEvent.click(screen.getByTestId("theme-dark"));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(screen.getByRole("status").textContent).toBe("The theme selection could not be saved.");
  });

  it("shows no failure message when the selection is saved", () => {
    renderToggle();
    fireEvent.click(screen.getByTestId("theme-light"));
    expect(screen.queryByRole("status")).toBeNull();
  });
});
