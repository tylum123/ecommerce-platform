import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

function loadTs(relativePath) {
  const filename = path.resolve(process.cwd(), relativePath);
  const localRequire = createRequire(filename);
  const { outputText } = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  new Function("module", "exports", "require", outputText)(mod, mod.exports, (id) => {
    if (id.startsWith("@/")) {
      return loadTs(`src/${id.slice(2)}.ts`);
    }
    return localRequire(id);
  });
  return mod.exports;
}

test("campaigns-location exposes valid Vietnam provinces and SSR-safe location helpers", () => {
  const mod = loadTs("src/lib/campaigns-location.ts");
  assert.ok(Array.isArray(mod.VIETNAM_LOCATIONS) && mod.VIETNAM_LOCATIONS.length >= 3);
  assert.equal(mod.readLocation(), null);
  assert.equal(mod.isNariNowDistrict("Hồ Chí Minh", "Quận 1"), true);
  assert.equal(mod.isNariNowDistrict("Unknown Province", "Unknown District"), false);
  assert.match(
    mod.formatLocationShort({ province: "Hồ Chí Minh", district: "Quận 1", ward: "Phường Bến Nghé" }),
    /Quận 1/,
  );
});
