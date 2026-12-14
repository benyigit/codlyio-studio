import { access, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildMarketing } from "./marketing/render.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const output = resolve(root, "dist");
const staticFiles = [
  "office.html",
  "app.js",
  "office3d.js",
  "office-layout.js",
  "workspace-store.js",
  "workspace-events.js",
  "runtime-client.js",
  "task-note-outbox.js",
  "device-model-client.js",
  "team-plan.js",
  "marketing-workspace.js",
  "workspace-recovery.js",
  "workspace-permissions.js",
  "styles.css",
  "landing.css",
  "landing.js",
  "landing-data.js",
  "legal.css",
  "legal.js",
  "theme.js",
  "i18n.js",
  "privacy.html",
  "terms.html",
  "cookies.html",
  "brand-mark.png",
  "favicon.svg",
  "favicon.ico",
  "apple-touch-icon.png",
  "site.webmanifest",
  "robots.txt"
];

await rm(output, { recursive: true, force: true });
await mkdir(resolve(output, "vendor/three"), { recursive: true });

for (const file of staticFiles) {
  await cp(resolve(root, file), resolve(output, file));
}
await cp(resolve(root, "assets"), resolve(output, "assets"), { recursive: true });
await buildMarketing(output);

const officePath = resolve(output, "office.html");
const officeHtml = (await readFile(officePath, "utf8")).replace(
  "/node_modules/@supabase/supabase-js/dist/umd/supabase.js",
  "/vendor/supabase.js"
);
await writeFile(officePath, officeHtml);

const office3dPath = resolve(output, "office3d.js");
const office3d = (await readFile(office3dPath, "utf8")).replace(
  "./node_modules/three/build/three.module.js",
  "/vendor/three/three.module.js"
);
await writeFile(office3dPath, office3d);

await cp(
  resolve(root, "node_modules/@supabase/supabase-js/dist/umd/supabase.js"),
  resolve(output, "vendor/supabase.js")
);
await cp(resolve(root, "node_modules/three/build"), resolve(output, "vendor/three"), { recursive: true });

// Fail the build when a shipped module imports a sibling file that was not copied.
const missing = [];
for (const file of staticFiles.filter(name => name.endsWith(".js"))) {
  const source = await readFile(resolve(output, file), "utf8");
  for (const match of source.matchAll(/(?:from|import)\s*\(?\s*["'](\.\/[^"']+)["']/g)) {
    try { await access(resolve(output, dirname(file), match[1])); }
    catch { missing.push(`${file} -> ${match[1]}`); }
  }
}
if (missing.length) throw new Error(`Static build is missing imported modules:\n${missing.join("\n")}`);

console.log(`Vercel static site built in ${output}`);
