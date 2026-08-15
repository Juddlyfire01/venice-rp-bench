export function hashSeed(text: string): number {
  let hash = 2166136261;
  for (const ch of text) {
    hash ^= ch.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function pickRandom<T>(items: T[], count: number, seed: string): T[] {
  const copy = [...items];
  let state = hashSeed(seed) || 1;
  const rand = (): number => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const a = copy[i];
    const b = copy[j];
    if (a === undefined || b === undefined) {
      continue;
    }
    copy[i] = b;
    copy[j] = a;
  }
  return copy.slice(0, Math.min(count, copy.length));
}

export function featuredModels<T>(
  sortedDesc: T[],
  seed: string,
): { top: T[]; mid: T[]; bottom: T[] } {
  const topCount = Math.min(5, sortedDesc.length);
  const bottomCount = Math.min(2, Math.max(0, sortedDesc.length - topCount));
  const top = sortedDesc.slice(0, topCount);
  const bottom = bottomCount > 0 ? sortedDesc.slice(-bottomCount) : [];
  const midPool = sortedDesc.slice(topCount, Math.max(topCount, sortedDesc.length - bottomCount));
  const mid = pickRandom(midPool, 3, `${seed}:mid`);
  return { top, mid, bottom };
}
