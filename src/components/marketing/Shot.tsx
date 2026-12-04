import { cn } from "@/lib/utils";

/**
 * A product screenshot. A plain image element on purpose: `next/image` writes an inline `style` attribute on every image,
 * and this application's Content-Security-Policy forbids inline styles. The files are already sized JPEGs in
 * `public/marketing`, so the optimizer adds little. Width and height reserve the space so the page does not jump.
 */
export function Shot({ src, alt, className, priority = false }: { src: string; alt: string; className?: string; priority?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} width={1440} height={900} loading={priority ? "eager" : "lazy"} decoding="async" className={cn("h-auto w-full", className)} />
  );
}
