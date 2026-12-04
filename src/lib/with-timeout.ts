/** Server actions do not carry a total-time bound; a stalled call must not leave the page on skeletons. */
export const ACTION_TIMEOUT_MS = 15_000;
export function withTimeout<T>(promise: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = setTimeout(() => reject(new Error("marketplace_request_timeout")), ACTION_TIMEOUT_MS);
    promise.then(
      (value) => {
        clearTimeout(id);
        resolve(value);
      },
      (err) => {
        clearTimeout(id);
        reject(err);
      },
    );
  });
}
