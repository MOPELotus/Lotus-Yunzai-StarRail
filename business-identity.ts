import { join, isAbsolute } from "node:path";
import type { createProfileStore } from "@lotus-yunzai/account";
import { isScopedBusinessIdentity, matchesScopedBusinessIdentity, resolveGameCommandIdentity, type GameCommandIdentity, type ScopedBusinessIdentity } from "../../lib/scoped-business-identity.ts";

type Store = ReturnType<typeof createProfileStore>;
const scopes = new WeakMap<object, ScopedBusinessIdentity>();
/** Service instances are explicitly bound by the game module factory, never by incoming JSON. */
export function bindStarRailBusinessScope(store: Store, scope: GameCommandIdentity | undefined) {
  if (scope === undefined) return;
  if (!isScopedBusinessIdentity(scope) || scope.store !== store || !scope.current() || !isAbsolute(scope.dataRoot)) {
    throw new DOMException("scoped-game-identity-invalid", "AbortError");
  }
  const previous = scopes.get(store);
  if (previous && previous !== scope) throw new DOMException("scoped-game-identity-replaced", "AbortError");
  scopes.set(store, scope);
}
export function starRailBusinessScope(store: object) { return scopes.get(store); }
export function starRailBusinessOwner(context: unknown, store: object): string | undefined {
  if (context === null || typeof context !== "object") return;
  const input = context as { profileOwner?: ScopedBusinessIdentity; user_id?: number; isDelegated?: boolean; protocolMessage?: Parameters<typeof matchesScopedBusinessIdentity>[1] };
  if (input.isDelegated && input.profileOwner !== undefined) return;
  try {
    const identity = resolveGameCommandIdentity(input, store as Store);
    const scope = scopes.get(store);
    if (!identity || !identity.current() || (identity.kind === "qqbot" ? identity !== scope : scope !== undefined)) return;
    return identity.owner;
  } catch { return; }
}
export function starRailBusinessDirectory(store: object, relative: string, fallback: string) {
  const scope = scopes.get(store);
  if (!scope) return fallback;
  if (!scope.current() || relative.startsWith("/") || relative.split(/[\\/]/u).some(part => part === ".." || part === ".")) {
    throw new DOMException("scoped-game-path-invalid", "AbortError");
  }
  return join(scope.dataRoot, "starrail", relative);
}
export function starRailBusinessOwnContext(context: unknown, owner: string) {
  if (context === null || typeof context !== "object") return false;
  const input = context as { profileOwner?: ScopedBusinessIdentity; user_id?: number; isDelegated?: boolean; protocolMessage?: Parameters<typeof matchesScopedBusinessIdentity>[1] };
  if (input.profileOwner !== undefined) return !input.isDelegated && isScopedBusinessIdentity(input.profileOwner) &&
    input.profileOwner.current() && input.profileOwner.owner === owner &&
    (input.protocolMessage === undefined || matchesScopedBusinessIdentity(input.profileOwner, input.protocolMessage));
  return input.user_id?.toString() === owner;
}

export function isStarRailBusinessOwnerKey(value: unknown): value is string {
  return typeof value === "string" && (/^[1-9]\d*$/u.test(value) || /^qqbot_[a-f0-9]{64}$/u.test(value));
}
export function starRailScopedArchiveOptions(scope: GameCommandIdentity | undefined) {
  return scope?.kind === "qqbot" ? { scopedOwner: { owner: scope.owner, current: scope.current, signal: scope.signal } } : {};
}

export function starRailBusinessAliasRoot(store: object) {
  return starRailBusinessScope(store) ? starRailBusinessDirectory(store, "configuration", "") : undefined;
}
