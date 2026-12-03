import { canonicalStarRailPanelCharacter } from "./panel-model.ts";

export function starRailFormPair(id: string) {
  const base = id.startsWith("2") ? `1${id.slice(1)}` : id;
  const enhanced = canonicalStarRailPanelCharacter(base, true);
  return enhanced === base ? undefined : { base, enhanced };
}

export function readStarRailCurrentForm(rows: readonly Record<string, unknown>[], base: string): string | undefined {
  const pair = starRailFormPair(base);
  if (!pair) return;
  const matches = rows.filter(row => String(row.id) === pair.base || String(row.id) === pair.enhanced);
  const forms = matches.map(row => {
    if (String(row.id) === pair.enhanced) return pair.enhanced;
    if (row.cur_enhanced_id === 1 || row.cur_enhanced_id === "1") return pair.enhanced;
    if (row.cur_enhanced_id === 0 || row.cur_enhanced_id === "0") return pair.base;
  });
  return forms.length > 0 && forms.every(id => id !== undefined && id === forms[0]) ? forms[0] : undefined;
}

export function createStarRailCurrentFormCache(now = Date.now) {
  const cached = new Map<string, { expires: number; rows: readonly Record<string, unknown>[] }>();
  return async (identity: string, base: string, read: () => Promise<readonly Record<string, unknown>[]>) => {
    const prior = cached.get(identity);
    if (prior && prior.expires > now()) return readStarRailCurrentForm(prior.rows, base);
    const rows = await read();
    if (cached.size >= 256) cached.delete(cached.keys().next().value!);
    cached.set(identity, { expires: now() + 30_000, rows });
    return readStarRailCurrentForm(rows, base);
  };
}

export function chooseStarRailForm<T extends { id: string }>(avatars: readonly T[], base: string, current?: string) {
  const pair = starRailFormPair(base);
  return current ? avatars.find(row => row.id === current) :
    avatars.find(row => row.id === pair?.enhanced) ?? avatars.find(row => row.id === base);
}
