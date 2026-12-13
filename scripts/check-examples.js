import { readdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const examplesDir = join(root, "examples");
const files = (await readdir(examplesDir))
  .filter(name => name.endsWith(".astra"))
  .sort();

if (files.length === 0) {
  console.error("No .astra examples were found.");
  process.exit(1);
}

let failed = false;
for (const file of files) {
  const path = join(examplesDir, file);
  const result = spawnSync(process.execPath, [join(root, "bin", "astra.js"), "check", path], {
    cwd: root,
    encoding: "utf8"
  });
  if (result.status !== 0) {
    failed = true;
    console.error("FAIL", file);
    if (result.stdout) process.stderr.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
  } else {
    console.log("OK", file);
  }
}

if (failed) process.exit(1);
console.log(`Checked ${files.length} ASTRA example(s).`);
