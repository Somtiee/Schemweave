/** The approval route for a purchase amount under the demo procurement policy. Thresholds are the ones its documents state (src/lib/demos/catalog.ts). */
export function approvalRoute(amount: number, policy: 1 | 2): Array<{ role: string; why: string }> {
  const director = policy === 1 ? 500_000 : 1_000_000;
  const route = [{ role: "Supervisor", why: "every purchase request" }];
  if (amount >= 50_000) route.push({ role: "Finance", why: "amount of at least 50,000" });
  if (amount > director) route.push({ role: "Director", why: `amount above ${director.toLocaleString("en-US")}` });
  return route;
}
