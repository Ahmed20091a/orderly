/**
 * Latest-wins guard for overlapping async requests. begin() starts a request and
 * returns an isCurrent() check; a later begin() or cancel() makes every earlier
 * check return false, so a slow response can never overwrite a newer one.
 */
export function createLatestWins() {
  let id = 0;
  return {
    begin(): () => boolean {
      const mine = ++id;
      return () => mine === id;
    },
    cancel(): void {
      id += 1;
    },
  };
}
