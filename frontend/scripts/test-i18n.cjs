const { execFileSync } = require("node:child_process");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");

const buildDir = mkdtempSync(path.join(tmpdir(), "grupora-i18n-test-"));
const tsc = path.join(__dirname, "..", "node_modules", "typescript", "bin", "tsc");

try {
  execFileSync(
    process.execPath,
    [
      tsc,
      "--target",
      "ES2022",
      "--module",
      "commonjs",
      "--moduleResolution",
      "node",
      "--resolveJsonModule",
      "--esModuleInterop",
      "--skipLibCheck",
      "--outDir",
      buildDir,
      path.join(__dirname, "..", "src", "lib", "i18n.ts"),
      path.join(__dirname, "..", "src", "lib", "format.ts"),
    ],
    { stdio: "inherit" }
  );
  execFileSync(process.execPath, ["--test", path.join(__dirname, "..", "tests", "i18n.test.cjs")], {
    env: { ...process.env, I18N_TEST_BUILD: path.join(buildDir, "i18n.js") },
    stdio: "inherit",
  });
} finally {
  rmSync(buildDir, { recursive: true, force: true });
}
