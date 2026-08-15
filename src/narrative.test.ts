import { describe, expect, it } from "vitest";
import { featuredModels, hashSeed, pickRandom } from "./narrative.ts";

describe("hashSeed", () => {
  it("is stable", () => {
    expect(hashSeed("abc")).toBe(hashSeed("abc"));
    expect(hashSeed("abc")).not.toBe(hashSeed("abd"));
  });
});

describe("pickRandom", () => {
  it("returns the requested count without duplicates", () => {
    const picked = pickRandom(["a", "b", "c", "d", "e", "f"], 3, "mid");
    expect(picked).toHaveLength(3);
    expect(new Set(picked).size).toBe(3);
  });
});

describe("featuredModels", () => {
  it("leaves leftover names in the mid pool only", () => {
    const names = ["t1", "t2", "t3", "t4", "t5", "m1", "m2", "m3", "m4", "b1", "b2"];
    const { top, mid, bottom } = featuredModels(names, "run");
    expect(top).toEqual(["t1", "t2", "t3", "t4", "t5"]);
    expect(bottom).toEqual(["b1", "b2"]);
    expect(mid.every((name) => name.startsWith("m"))).toBe(true);
    expect(featuredModels(names, "run").mid).toEqual(mid);
  });
});
