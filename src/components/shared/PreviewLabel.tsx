import { Badge } from "@/components/ui/badge";

/** Marks content that illustrates a feature without being the working feature. */
export function PreviewLabel({ children = "Preview" }: { children?: string }) {
  return (
    <Badge tone="accent" data-testid="preview-label">
      {children}
    </Badge>
  );
}
