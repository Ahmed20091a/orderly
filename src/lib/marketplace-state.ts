/** True only when both lists loaded fine and are really empty. A load error never counts as "no stores yet". */
export function isMarketplaceEmpty(s: {
  storesCount: number | null;
  productsCount: number | null;
  filtering: boolean;
  error: string;
}): boolean {
  if (s.storesCount === null || s.productsCount === null) return false;
  return s.storesCount === 0 && s.productsCount === 0 && !s.filtering && !s.error;
}
