#!/usr/bin/env bun
import { $ } from "bun";
import { existsSync, rmSync } from "node:fs";
import path from "node:path";

const docsRoot = path.resolve(import.meta.dir, "..");
const apiDir = path.join(docsRoot, "content", "api");

rmSync(apiDir, { recursive: true, force: true });
rmSync(path.join(docsRoot, "dist"), { recursive: true, force: true });
await $`bunx typedoc --options typedoc.json`.cwd(docsRoot);

const mdFiles = await Array.fromAsync(
  new Bun.Glob("**/*.md").scan({ cwd: apiDir, absolute: true }),
);

function stripRedundantDefaultColumn(markdown: string): string {
  const lines = markdown.split("\n");
  const out: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (!line.startsWith("|")) {
      out.push(line);
      continue;
    }

    const tableLines: string[] = [];
    while (i < lines.length && (lines[i] ?? "").startsWith("|")) {
      tableLines.push(lines[i]!);
      i++;
    }
    i--;

    const parseRow = (row: string) =>
      row
        .slice(1, -1)
        .split(/(?<!\\)\|/)
        .map((c) => c.trim());

    const headers = parseRow(tableLines[0] ?? "");
    const typeIdx = headers.indexOf("Type");
    const defaultIdx = headers.indexOf("Default value");

    if (
      tableLines.length >= 3 &&
      typeIdx !== -1 &&
      defaultIdx !== -1 &&
      tableLines.slice(2).every((row) => {
        const cols = parseRow(row);
        return cols[typeIdx] === cols[defaultIdx];
      })
    ) {
      for (const row of tableLines) {
        const cols = parseRow(row);
        cols.splice(defaultIdx, 1);
        out.push(`| ${cols.join(" | ")} |`);
      }
    } else {
      out.push(...tableLines);
    }
  }

  return out.join("\n");
}

await Promise.all(
  mdFiles.map(async (full) => {
    let content = await Bun.file(full).text();
    // Strip .md extension from internal /api/... links so Fumapress routes & link-validation resolve cleanly.
    content = content.replace(/\]\(\/api\/([^)#]+)\.md(#[^)]*)?\)/g, "](/api/$1$2)");
    content = stripRedundantDefaultColumn(content);

    if (!content.startsWith("---\n")) {
      const title = path.basename(full, ".md");
      content = `---\ntitle: ${JSON.stringify(title)}\n---\n\n${content}`;
    }

    await Bun.write(full, content);
  }),
);

const sectionTitles = {
  variables: "Controller & Constants",
  functions: "Hooks & Components",
  interfaces: "Interfaces",
  "type-aliases": "Types",
} as const;

const writeJson = (filePath: string, data: unknown) =>
  Bun.write(filePath, `${JSON.stringify(data, null, 2)}\n`);

await Promise.all([
  writeJson(path.join(apiDir, "meta.json"), {
    title: "API Reference",
    pages: ["index", ...Object.keys(sectionTitles)],
  }),
  ...Object.entries(sectionTitles)
    .filter(([folder]) => existsSync(path.join(apiDir, folder)))
    .map(([folder, title]) => writeJson(path.join(apiDir, folder, "meta.json"), { title })),
]);
