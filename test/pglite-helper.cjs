/* eslint-disable @typescript-eslint/no-require-imports -- shared PGlite test resolver */
function resolvePglitePath() {
  const configured = process.env.NARI_TEST_PGLITE_PATH?.trim();
  if (configured) return configured;
  try {
    return require.resolve("@electric-sql/pglite");
  } catch {
    return null;
  }
}

const PGLITE_PATH = resolvePglitePath();

function loadPglite() {
  if (!PGLITE_PATH) {
    throw new Error("PGlite is not available");
  }
  const mod = require(PGLITE_PATH);
  return mod.PGlite;
}

module.exports = {
  PGLITE_PATH,
  loadPglite,
};
