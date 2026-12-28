import { readFileSync, writeFileSync } from "node:fs";

const [first, second] = process.argv.slice(2);
const checkOnly = first === "--check";
const version = checkOnly ? second : first;
const stableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
if (!version || !stableVersion.test(version)) {
  throw new Error("Desktop releases require a stable X.Y.Z version");
}

// Only the root crate changes; keep locked dependency versions intact without requiring Rust.
const files: [string, RegExp][] = [
  ["../package.json", /^(\s*"version": ")[^"]+("[,]?)$/m],
  ["../src-tauri/tauri.conf.json", /^(\s*"version": ")[^"]+("[,]?)$/m],
  ["../src-tauri/Cargo.toml", /^(\[package\]\r?\nname = "blockout"\r?\nversion = ")[^"]+("$)/m],
  ["../src-tauri/Cargo.lock", /^(\[\[package\]\]\r?\nname = "blockout"\r?\nversion = ")[^"]+("$)/m],
];
const updates = files.map(([relPath, pattern]): [URL, string] => {
  const file = new URL(relPath, import.meta.url);
  const contents = readFileSync(file, "utf8");
  if (!pattern.test(contents)) {
    throw new Error(`Could not find the app version in ${relPath}`);
  }
  return [
    file,
    contents.replace(
      pattern,
      (_, prefix: string, suffix: string) => `${prefix}${version}${suffix}`,
    ),
  ];
});
if (!checkOnly) {
  for (const [file, contents] of updates) writeFileSync(file, contents);
}
