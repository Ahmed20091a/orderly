import { describe, expect, it } from "vitest";
import { createLatestWins } from "@/lib/latest-wins";

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** Mirrors the component: each request applies its result only while isCurrent() holds. */
function run(gate: ReturnType<typeof createLatestWins>, d: { promise: Promise<string> }, applied: string[]) {
  const isCurrent = gate.begin();
  return d.promise.then((v) => {
    if (!isCurrent()) return;
    applied.push(v);
  });
}

describe("createLatestWins", () => {
  it("search A then B: B resolves first and applies, A resolving later is ignored", async () => {
    const gate = createLatestWins();
    const applied: string[] = [];
    const a = deferred<string>();
    const b = deferred<string>();
    const pa = run(gate, a, applied);
    const pb = run(gate, b, applied);
    b.resolve("B");
    await pb;
    expect(applied).toEqual(["B"]);
    a.resolve("A");
    await pa;
    expect(applied).toEqual(["B"]);
  });

  it("initial load vs search: a slow initial response cannot overwrite the search result", async () => {
    const gate = createLatestWins();
    const applied: string[] = [];
    const initial = deferred<string>();
    const search = deferred<string>();
    const pi = run(gate, initial, applied);
    const ps = run(gate, search, applied);
    search.resolve("search");
    await ps;
    initial.resolve("initial");
    await pi;
    expect(applied).toEqual(["search"]);
  });

  it("initial load resolving before any search still applies", async () => {
    const gate = createLatestWins();
    const applied: string[] = [];
    const initial = deferred<string>();
    const pi = run(gate, initial, applied);
    initial.resolve("initial");
    await pi;
    expect(applied).toEqual(["initial"]);
  });

  it("cancel (unmount) drops every in-flight response", async () => {
    const gate = createLatestWins();
    const applied: string[] = [];
    const a = deferred<string>();
    const pa = run(gate, a, applied);
    gate.cancel();
    a.resolve("A");
    await pa;
    expect(applied).toEqual([]);
  });
});
