import { expect, test } from "bun:test";
import { chooseStarRailForm, createStarRailCurrentFormCache, readStarRailCurrentForm } from "../panel-current-form.ts";

test("basic IDs do not imply a normal form; explicit enhanced state wins", () => {
  expect(readStarRailCurrentForm([{ id: 1205 }], "1205")).toBeUndefined();
  expect(readStarRailCurrentForm([{ id: 1205, cur_enhanced_id: 1 }], "1205")).toBe("2205");
  expect(readStarRailCurrentForm([{ id: 1205, cur_enhanced_id: 0 }], "1205")).toBe("1205");
  expect(readStarRailCurrentForm([{ id: 1205, cur_enhanced_id: 2 }], "1205")).toBeUndefined();
});
test("known state never uses another form; unknown prefers enhanced", () => {
  const avatars = [{ id: "1205" }, { id: "2205" }];
  expect(chooseStarRailForm(avatars, "1205")?.id).toBe("2205");
  expect(chooseStarRailForm(avatars, "1205", "1205")?.id).toBe("1205");
  expect(chooseStarRailForm([avatars[0]!], "1205", "2205")).toBeUndefined();
  expect(chooseStarRailForm([avatars[0]!], "1205")?.id).toBe("1205");
});
test("state cache is bounded by identity and lifetime and failed reads are not cached", async () => {
  let now = 0, calls = 0;
  const cached = createStarRailCurrentFormCache(() => now);
  const read = async () => { calls++; return [{ id: 1205, cur_enhanced_id: 1 }]; };
  await cached("account-1", "1205", read);
  await cached("account-1", "1205", read);
  expect(calls).toBe(1);
  await cached("account-2", "1205", read);
  expect(calls).toBe(2);
  now = 30_001;
  await cached("account-1", "1205", read);
  expect(calls).toBe(3);
  await expect(cached("failed", "1205", async () => { throw Error(); })).rejects.toThrow();
  expect(await cached("failed", "1205", read)).toBe("2205");
});
