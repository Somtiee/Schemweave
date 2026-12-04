import type { ReactNode } from "react";
import { AppShell } from "@/components/workspace/AppShell";
import { WorkspaceProvider } from "@/components/workspace/WorkspaceProvider";

/** The workspace: every route here shares the project context and the application shell. */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <WorkspaceProvider>
      <AppShell>{children}</AppShell>
    </WorkspaceProvider>
  );
}
