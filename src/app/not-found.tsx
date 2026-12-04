import Link from "next/link";

export default function NotFound() {
  return (
    <section data-testid="not-found" className="space-y-3">
      <h1 className="text-xl font-semibold">Page not found</h1>
      <p>The page you requested was not found.</p>
      <Link href="/" className="text-primary underline">
        Go to the landing page
      </Link>
    </section>
  );
}
