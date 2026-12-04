import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// Node 25 ships an experimental global `localStorage` that shadows jsdom''s and lacks clear/getItem.
// Install a plain in-memory Storage so tests see the same API as a browser.
class MemoryStorage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  getItem(key: string): string | null {
    return this.map.has(String(key)) ? (this.map.get(String(key)) as string) : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(String(key), String(value));
  }
  removeItem(key: string): void {
    this.map.delete(String(key));
  }
  clear(): void {
    this.map.clear();
  }
}
const storage = new MemoryStorage();
for (const target of [globalThis, window] as object[]) {
  Object.defineProperty(target, "localStorage", { value: storage, configurable: true, writable: true });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  document.documentElement.className = "";
});

// jsdom has no matchMedia; next-themes reads it.
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }),
});
