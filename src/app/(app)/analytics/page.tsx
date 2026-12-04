"use client";
import { AnalyticsView } from "@/components/insights/AnalyticsView";
import { DevelopmentState, PageHeader, ProjectGate } from "@/components/workspace/PageParts";

export default function AnalyticsPage() {
  return (
    <>
      <PageHeader
        path="/analytics"
        title="Analytics"
        description="Counts, distributions, totals, workflow figures, time series and alerts computed from the records of this project. Nothing is estimated or sample data."
      />
      <ProjectGate>
        <AnalyticsView />
      </ProjectGate>
      <DevelopmentState
        path="/analytics"
        exists={[
          "Metrics configured in the studio: record counts, distributions, grouped totals, time series, pending requests, approval turnaround, completion rate, levels at or below an alert, and due dates",
          "A local date range with validation, and CSV export of every metric and every entity",
          "Figures that change as soon as records or workflow steps change; nothing leaves this browser",
          "Saved report layouts: named reports of metrics, charts, record tables with columns, filters, grouping and sorting, and text, with a date range, reordering, duplication, CSV export and printing",
          "Local schedules of draft checks and report exports: hourly, daily or weekly, run now, enable and disable, run history with status and the exported file, one run per slot across tabs, and a single catch-up run after the application was closed",
        ]}
        planned={["Schedules that run while the browser is closed (needs a hosted scheduler and hosted mode)"]}
      />
    </>
  );
}
