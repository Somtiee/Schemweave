"use client";

import { NotAvailableControl } from "@/components/shared/NotAvailableControl";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { TourInvite } from "@/components/tour/TourInvite";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/workspace/PageParts";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";

export default function SettingsPage() {
  const { sidebarCollapsed, setSidebarCollapsed, activeProject, workspaces } = useWorkspace();
  return (
    <>
      <PageHeader path="/settings" title="Settings" description="Preferences are stored in this browser and restored on your next visit." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-3">
          <h2 className="text-lg font-semibold tracking-tight">Appearance</h2>
          <p className="text-sm text-muted">Light, dark or follow your system. The theme choice is kept in this browser only.</p>
          <ThemeToggle testIdPrefix="settings-theme" />
        </Card>

        <Card className="space-y-3">
          <h2 className="text-lg font-semibold tracking-tight">Guided tour</h2>
          <TourInvite compact />
        </Card>

        <Card className="space-y-3">
          <h2 className="text-lg font-semibold tracking-tight">Navigation</h2>
          <label className="flex min-h-10 items-center gap-3 text-sm">
            <input type="checkbox" className="h-4 w-4" checked={sidebarCollapsed} onChange={(e) => setSidebarCollapsed(e.target.checked)} data-testid="pref-sidebar" />
            Keep the sidebar collapsed on desktop
          </label>
          <p className="text-xs text-muted">The sidebar is a drawer on screens narrower than 1024 px, so this applies to wide screens.</p>
        </Card>

        <Card className="space-y-3">
          <h2 className="text-lg font-semibold tracking-tight">Workspace</h2>
          <dl className="space-y-2 text-sm">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-muted">Workspaces</dt>
              <dd>{workspaces.length}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-muted">Active project</dt>
              <dd>{activeProject ? <UntrustedText value={activeProject.name} /> : "none"}</dd>
            </div>
          </dl>
        </Card>

        <Card className="space-y-3">
          <h2 className="text-lg font-semibold tracking-tight">Storage mode</h2>
          <p className="text-sm">
            Your work is stored in this browser (IndexedDB) on this device. Nothing is sent to a server. Cloud sync does not exist in this version.
          </p>
          <NotAvailableControl label="Cloud sync" />
          <NotAvailableControl label="Sign in and sharing" />
        </Card>
      </div>
    </>
  );
}
