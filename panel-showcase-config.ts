import { createTranslator as createTextTranslator } from "../../packages/i18n/index.ts";
import messageCatalog from "./i18n/zh-CN.json";
const $t = createTextTranslator("starrail", messageCatalog.messages);
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { readOptionalLocalConfig } from "../../lib/config.ts";
import { object } from "./panel-model.ts";
import { ShowcaseError } from "./panel-showcase.ts";
import { normalizePublicServiceName, normalizePublicServiceUrl } from "../../packages/http/public-service-url.ts";

const generatedConfig = "plugins/miao-plugin/config/cfg.js";
const maxLegacyBytes = 64 * 1024;
const invalid = () => new ShowcaseError($t("panel-showcase-config.text_0256c0f4c8"));

function selector(value: unknown) {
  const text = typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
  if (!/^[0-5]{1,3}$/u.test(text)) throw invalid();
  return text;
}

async function readLegacySelector(root: URL) {
  let handle;
  try {
    handle = await open(new URL(generatedConfig, root), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw invalid();
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > maxLegacyBytes) throw invalid();
    const bytes = Buffer.alloc(stat.size);
    for (let offset = 0; offset < bytes.length;) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) throw invalid();
      offset += bytesRead;
    }
    const current = await handle.stat();
    if (current.size !== stat.size || current.mtimeMs !== stat.mtimeMs || current.ctimeMs !== stat.ctimeMs) throw invalid();
    const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/\/\*[\s\S]*?\*\//gu, "");
    const rows = source.split(/\r?\n/u).filter(line => /^\s*export\s+const\s+srProfileServer\b/u.test(line));
    if (!rows.length) return;
    const literal = /^\s*export\s+const\s+srProfileServer\s*=\s*(?:(["'])([0-5]{1,3})\1|([0-5]{1,3}))\s*;?\s*(?:\/\/.*)?$/u.exec(rows[0]!);
    if (rows.length !== 1 || !literal) throw invalid();
    return selector(literal[2] ?? literal[3]);
  } catch {
    throw invalid();
  } finally {
    await handle.close();
  }
}

export async function readShowcaseServer(root = new URL("../../", import.meta.url), override = Bun.env.LOTUS_STAR_RAIL_SHOWCASE_SERVER) {
  if (override?.trim()) return selector(override);
  const config = await readOptionalLocalConfig(root, "global").catch(() => { throw invalid(); });
  const preferred = object(config?.starrail)?.showcase_server;
  if (preferred !== undefined) return selector(preferred);
  return await readLegacySelector(root) ?? "0";
}

export async function readShowcaseSettings(root = new URL("../../", import.meta.url), overrides: {
  readonly selector?: string; readonly url?: string; readonly name?: string;
} = {}): Promise<{ selector: string; url: string; name: string }> {
  const selected = overrides.selector ?? Bun.env.LOTUS_STAR_RAIL_SHOWCASE_SERVER;
  const forced = selected?.trim() ? selector(selected) : undefined;
  const local = await readOptionalLocalConfig(root, "global").catch(() => {
    if (forced && !forced.includes("5")) return;
    throw invalid();
  });
  const config = object(local?.starrail);
  const choice = forced ?? (config?.showcase_server !== undefined
    ? selector(config.showcase_server) : await readLegacySelector(root) ?? "0");
  const raw = overrides.url ?? (Bun.env.LOTUS_STAR_RAIL_SHOWCASE_URL?.trim() || config?.showcase_url || "");
  const url = normalizePublicServiceUrl(raw);
  if (raw !== "" && url === undefined) throw invalid();
  const rawName = overrides.name ?? (Bun.env.LOTUS_STAR_RAIL_SHOWCASE_NAME?.trim() || config?.showcase_name || "");
  if (typeof rawName !== "string" || !rawName.isWellFormed()) throw invalid();
  const name = normalizePublicServiceName(rawName, "");
  return { selector: choice, url: url || "", name };
}

export function createStarRailCustomShowcaseSettingsSchema() {
  const fields = [
    { key: "starrailShowcaseUrl", label: $t("panel-showcase-config.customUrlLabel"), type: "text" as const,
      readonly: !!Bun.env.LOTUS_STAR_RAIL_SHOWCASE_URL?.trim(),
      hint: $t("panel-showcase-config.customUrlHint", { uid: "{uid}" }) },
    { key: "starrailShowcaseName", label: $t("panel-showcase-config.customNameLabel"), type: "text" as const,
      readonly: !!Bun.env.LOTUS_STAR_RAIL_SHOWCASE_NAME?.trim(), hint: $t("panel-showcase-config.customNameHint") },
  ];
  return {
    fields,
    values(settings: Awaited<ReturnType<typeof readShowcaseSettings>>) {
      return { starrailShowcaseUrl: settings.url, starrailShowcaseName: settings.name };
    },
    edits(current: Readonly<Record<string, unknown>>, values: Readonly<Record<string, unknown>>) {
      const url = normalizePublicServiceUrl(values.starrailShowcaseUrl), name = values.starrailShowcaseName;
      if (url === undefined || url !== values.starrailShowcaseUrl || typeof name !== "string" ||
          name !== "" && name !== normalizePublicServiceName(name) || typeof values.starrailSource !== "string" ||
          values.starrailSource.includes("5") && !url) return;
      const edits: { readonly path: readonly ["starrail", "showcase_url" | "showcase_name"]; readonly value: string }[] = [];
      for (const [field, key, value, env] of [
        ["starrailShowcaseUrl", "showcase_url", url, "LOTUS_STAR_RAIL_SHOWCASE_URL"],
        ["starrailShowcaseName", "showcase_name", name, "LOTUS_STAR_RAIL_SHOWCASE_NAME"],
      ] as const) {
        if (value === current[field]) continue;
        if (Bun.env[env]?.trim()) return;
        edits.push({ path: ["starrail", key], value });
      }
      return edits;
    },
  };
}
