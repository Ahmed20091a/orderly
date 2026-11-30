/** Pure helper functions for CountUp animation math and validation, testable in Node without DOM. */

export function validateCountUpParams(value: number, duration: number) {
  const safeValue = Number.isFinite(value) ? value : 0;
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 900;
  return { safeValue, safeDuration };
}

export function calculateCountUpValue(start: number, target: number, progress: number, isInteger: boolean): number {
  const clampedProgress = Math.min(1, Math.max(0, progress));
  const eased = 1 - Math.pow(1 - clampedProgress, 3);
  const current = start + (target - start) * eased;
  return isInteger ? Math.round(current) : Math.round(current * 100) / 100;
}
