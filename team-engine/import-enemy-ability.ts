import { compileEnemyAbility } from "./native/enemy/ability.ts";

// A local, read-only compiler: stdout is JSON, and a rejected bundle never emits a partial template.
const input = process.argv[2];
if (!input) {
  console.error("usage: bun team-engine/import-enemy-ability.ts <source-bundle.json>");
  process.exitCode = 2;
} else {
  try {
    const file = Bun.file(input);
    if (file.size > 512 * 1024) throw new RangeError("enemy_ability:input_limit");
    const result = compileEnemyAbility(await file.json());
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 1;
  } catch (error) {
    console.log(JSON.stringify({ ok: false, unsupported: [{ path: "$", node_type: "SourceFile",
      reason: error instanceof RangeError ? "input_size_limit" : "invalid_or_unreadable_json" }] }));
    process.exitCode = 1;
  }
}
