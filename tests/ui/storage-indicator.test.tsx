import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CLOUD_SYNC_ENABLED, StorageIndicator } from "@/components/shell/StorageIndicator";

describe("StorageIndicator", () => {
  it("states Cloud_Sync is disabled at compile time", () => {
    expect(CLOUD_SYNC_ENABLED).toBe(false);
  });

  it("always reads 'Local browser storage' while cloud sync is disabled", () => {
    render(<StorageIndicator />);
    expect(screen.getByTestId("storage-indicator").textContent).toBe("Local browser storage");
  });
});
