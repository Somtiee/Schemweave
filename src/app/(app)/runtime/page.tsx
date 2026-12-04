"use client";
import { Suspense } from "react";
import { AppRuntime } from "@/components/app/AppRuntime";
import { LoadingState } from "@/components/shared/StateViews";

/** The generated application. It renders its own frame; see AppShell, which steps aside for this route. */
export default function RuntimePage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-3xl p-6"><LoadingState /></div>}>
      <AppRuntime />
    </Suspense>
  );
}
