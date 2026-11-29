import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const roots = ["app/components/ui", "app/styles"];
const hex = /#[0-9a-fA-F]{3,8}\b/;
const failures = [];

async function walk(directory) {
  let entries = [];
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await walk(path);
    else if (/\.(css|tsx|ts)$/.test(entry.name)) {
      const source = await readFile(path, "utf8");
      source.split("\n").forEach((line, index) => {
        const code = line.replace(/\/\*.*?\*\//g, "").replace(/\/\/.*$/, "");
        if (hex.test(code)) failures.push(`${path}:${index + 1}: ${line.trim()}`);
      });
    }
  }
}

for (const root of roots) await walk(root);

if (failures.length) {
  console.error("Cores hexadecimais fora dos tokens semânticos:\n" + failures.join("\n"));
  process.exit(1);
}

console.log("Tokens de UI sem hexadecimais soltos.");
