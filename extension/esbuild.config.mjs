import { build } from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";

await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });

const apiBaseUrl = process.env.GRUPORA_API_URL ?? "http://localhost:8000/api";

const common = {
  bundle: true,
  target: ["chrome120"],
  logLevel: "info",
  sourcemap: false,
  define: { __GRUPORA_API_BASE_URL__: JSON.stringify(apiBaseUrl) },
};

const bundles = [
  { entryPoints: ["src/background/index.ts"], outfile: "dist/background.js", format: "esm" },
  { entryPoints: ["src/content/index.ts"], outfile: "dist/content.js", format: "iife" },
  { entryPoints: ["src/ui/index.ts"], outfile: "dist/ui.js", format: "iife" },
];

for (const bundle of bundles) {
  await build({ ...common, ...bundle });
}

await cp("manifest.json", "dist/manifest.json");
await cp("ui.html", "dist/ui.html");
await cp("ui.css", "dist/ui.css");
await cp("icons", "dist/icons", { recursive: true });

console.log(`Extension built into extension/dist/ (API: ${apiBaseUrl})`);
