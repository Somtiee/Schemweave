import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { UntrustedText } from "@/components/shared/UntrustedText";

describe("UntrustedText", () => {
  it("shows markup characters literally and creates no element", () => {
    const text = `<img src=x onerror="alert(1)"> & "quoted" 'single' <script>boom()</script>`;
    const { container } = render(<UntrustedText value={text} />);
    expect(container.textContent).toBe(text);
    expect(container.querySelector("img, script")).toBeNull();
    expect(container.querySelectorAll("*")).toHaveLength(1);
  });

  it("keeps a URL as inert text: no link, no loaded resource", () => {
    const { container } = render(<UntrustedText value="https://example.invalid/payload.png" />);
    expect(container.textContent).toBe("https://example.invalid/payload.png");
    expect(container.querySelector("a, img, iframe, link, script")).toBeNull();
  });
});
