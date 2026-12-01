// Single source of truth for integrationId list normalization. The gateway-save
// action, the payment webhook, and migration 0097 (record_gateway_payment) all
// apply the same rules: split on comma, trim each entry, drop empty entries,
// dedupe. Canonical stored form is the ids joined with "," (no spaces).

export function normalizeIntegrationIds(raw: string): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const id = part.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out.join(",");
}

export function integrationIdAllowed(raw: string, integration: string): boolean {
  const want = integration.trim();
  if (!want) return false;
  return normalizeIntegrationIds(raw).split(",").includes(want);
}
