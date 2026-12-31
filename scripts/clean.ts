#!/usr/bin/env bun
import { rmSync } from "node:fs";
import path from "node:path";

import { SUBTARGETS } from "./util.ts";

const cwd = process.cwd();
const clean = (...segments: string[]) =>
  rmSync(path.join(cwd, ...segments), { recursive: true, force: true });

const target = process.argv[2];

if (target === "docs") {
  clean("docs", "dist");
  clean("docs", ".source");
  clean("docs", "content", "api");
  clean("docs", "src", "pages.gen.ts");
} else if (target && (SUBTARGETS as readonly string[]).includes(target)) {
  clean(target, "build");
  clean(target, "tsconfig.tsbuildinfo");
} else {
  clean("build");
  clean("coverage");
  for (const subtarget of SUBTARGETS) {
    clean(subtarget, "build");
    clean(subtarget, "tsconfig.tsbuildinfo");
  }
  clean("docs", "dist");
  clean("docs", ".source");
  clean("docs", "content", "api");
  clean("docs", "src", "pages.gen.ts");
}
