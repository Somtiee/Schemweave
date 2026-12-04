import { fireEvent, render, screen } from "@testing-library/react";
import { Component, useState, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { ErrorView, summarizeError } from "@/components/shell/ErrorView";

class Harness extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    return this.state.error ? <ErrorView error={this.state.error} reset={() => this.setState({ error: null })} /> : this.props.children;
  }
}

function Bomb({ message }: { message: string }): ReactNode {
  throw new Error(message);
}

describe("ErrorView", () => {
  it("limits the summary to 200 characters of plain text with no stack trace", () => {
    const err = new Error("x".repeat(500));
    expect(summarizeError(err)).toHaveLength(200);
    render(<ErrorView error={err} reset={() => {}} />);
    expect(screen.getByText("An error occurred")).toBeTruthy();
    expect(screen.getByTestId("error-summary").textContent).toHaveLength(200);
    expect(document.body.textContent).not.toMatch(/\bat\s+\S+\s+\(/);
  });

  it("shows markup in the message literally", () => {
    render(<ErrorView error={new Error("<b>bold</b>")} reset={() => {}} />);
    expect(screen.getByTestId("error-summary").textContent).toBe("<b>bold</b>");
    expect(document.querySelector("b")).toBeNull();
  });

  it("re-attempts on retry and shows the boundary again when the retry throws", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let attempts = 0;
    function Flaky(): ReactNode {
      attempts++;
      throw new Error(`failure ${attempts}`);
    }
    render(
      <Harness>
        <Flaky />
      </Harness>,
    );
    // React may retry a failed render before committing the boundary, so the count is not fixed.
    const first = Number(/^failure (\d+)$/.exec(screen.getByTestId("error-summary").textContent ?? "")?.[1]);
    expect(first).toBeGreaterThanOrEqual(1);
    const before = attempts;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(attempts).toBeGreaterThan(before);
    expect(screen.getByTestId("error-summary").textContent).toMatch(/^failure \d+$/);
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("recovers when the retry succeeds", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let fail = true;
    function Sometimes(): ReactNode {
      if (fail) throw new Error("first");
      return <p>recovered</p>;
    }
    render(
      <Harness>
        <Sometimes />
      </Harness>,
    );
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(screen.getByText("recovered")).toBeTruthy();
    void Bomb;
    void useState;
  });
});
