import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { samePath } from "../../packages/storage/private-path.ts";
import { compileEnemyAbility } from "./team-engine/native/enemy/ability.ts";

export const starRailEnemyAbilityId = /^[a-z0-9][a-z0-9_-]{0,63}$/u;
export const starRailEnemyAbilityDirectory = fileURLToPath(new URL("../../data/starrail/enemy-abilities/", import.meta.url));
const maximumBytes = 512 * 1024;

export class StarRailEnemyAbilityError extends Error {
  constructor(readonly code: "invalid" | "missing" | "unreadable" | "unsupported", readonly id: string) {
    super(`starrail-enemy-ability:${code}`);
    this.name = "StarRailEnemyAbilityError";
  }
}

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** Read one deployer-provided JSON bundle. This module never creates or downloads models. */
export async function readStarRailEnemyAbility(id: string, {
  directory = starRailEnemyAbilityDirectory, signal,
}: { readonly directory?: string; readonly signal?: AbortSignal } = {}): Promise<unknown> {
  if (!starRailEnemyAbilityId.test(id)) throw new StarRailEnemyAbilityError("invalid", "");
  signal?.throwIfAborted();
  const root = resolve(directory), path = join(root, `${id}.json`);
  try {
    if (!(await lstat(root)).isDirectory() || !samePath(await realpath(root), root)) {
      throw new StarRailEnemyAbilityError("unreadable", id);
    }
    const before = await lstat(path);
    if (!before.isFile() || before.nlink !== 1 || before.size <= 0 || before.size > maximumBytes ||
        !samePath(await realpath(path), path)) throw new StarRailEnemyAbilityError("unreadable", id);
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    let bytes: Buffer;
    try {
      const unchanged = async () => {
        const current = await handle.stat();
        return current.isFile() && current.nlink === 1 && current.dev === before.dev && current.ino === before.ino &&
          current.size === before.size && current.ctimeMs === before.ctimeMs && current.mtimeMs === before.mtimeMs;
      };
      if (!await unchanged()) throw new StarRailEnemyAbilityError("unreadable", id);
      bytes = Buffer.alloc(before.size);
      for (let offset = 0; offset < bytes.length;) {
        signal?.throwIfAborted();
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
        if (!bytesRead) throw new StarRailEnemyAbilityError("unreadable", id);
        offset += bytesRead;
      }
      const after = await lstat(path);
      if (!await unchanged() || after.dev !== before.dev || after.ino !== before.ino || after.nlink !== 1 ||
          !samePath(await realpath(path), path)) throw new StarRailEnemyAbilityError("unreadable", id);
    } finally { await handle.close(); }
    signal?.throwIfAborted();
    const raw: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!object(raw) || !object(raw.enemy) || !Array.isArray(raw.skills) || !object(raw.sources) ||
        !object(raw.sources.character_config) || !object(raw.sources.abilities)) {
      throw new StarRailEnemyAbilityError("unreadable", id);
    }
    const bundle = { enemy: raw.enemy, skills: raw.skills, sources: raw.sources,
      ...(raw.triggers === undefined ? {} : { triggers: raw.triggers }),
      ...(raw.policy === undefined ? {} : { policy: raw.policy }) };
    if (!compileEnemyAbility(bundle).ok) throw new StarRailEnemyAbilityError("unsupported", id);
    signal?.throwIfAborted();
    return bundle;
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof StarRailEnemyAbilityError) throw error;
    throw new StarRailEnemyAbilityError((error as NodeJS.ErrnoException)?.code === "ENOENT" ? "missing" : "unreadable", id);
  }
}
