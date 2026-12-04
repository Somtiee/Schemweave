"use client";
import { Suspense } from "react";
import { LoadingState } from "@/components/shared/StateViews";
import { RuleReview } from "@/components/modeling/RuleReview";
import { DevelopmentState, PageHeader, ProjectGate } from "@/components/workspace/PageParts";

export default function RulesPage() {
  return (
    <>
      <PageHeader
        path="/rules"
        title="Rule review center"
        description="Candidate rules found in your documents, each with its original text, source, typed parts and the evidence for its confidence. Nothing is enforced until you approve it."
      />
      <ProjectGate>
        <Suspense fallback={<LoadingState />}>
          <RuleReview />
        </Suspense>
      </ProjectGate>
      <DevelopmentState
        path="/rules"
        exists={[
          "Extraction of candidate rules from sentences and approval tables that match 16 documented patterns, with evidence-based confidence",
          "A manual review queue for unsupported and ambiguous statements",
          "Approve, reject, reopen and correct, each in one transaction with an audit event; critical rules need an explicit confirmation",
          "Exact decimal evaluation of approved rules, and a tester that shows the result for values you type",
          "Approved constraint rules run on every record a generated application creates or changes, and approval rules route its requests",
          "Writing a rule with several comparisons combined by and, or and not, in a condition builder or as an expression, scoped to an entity",
          "Rules extracted from scanned PDFs after their text was recognized and reviewed on the import page",
        ]}
        planned={["Turning a sentence with several comparisons into one rule automatically (write it with the condition builder instead)"]}
      />
    </>
  );
}
