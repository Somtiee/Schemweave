/**
 * Renders imported or user-supplied text as a React text node. React escapes it, so `<`, `>`, `&`,
 * quotes and URLs display literally: nothing becomes an element, a link or a loaded resource.
 */
export function UntrustedText({ value, className }: { value: string; className?: string }) {
  return <span className={className}>{value}</span>;
}
