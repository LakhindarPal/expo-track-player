import { existsSync } from "node:fs";
import path from "node:path";

export const SUBTARGETS = ["plugin"] as const;

export function resolveBin(name: string): string {
  const binName = process.platform === "win32" ? `${name}.cmd` : name;
  const localBin = path.join(process.cwd(), "node_modules", ".bin", binName);
  if (existsSync(localBin)) {
    return localBin;
  }
  return Bun.which(name) ?? binName;
}

export function runSync(cmd: string[]): number {
  const result = Bun.spawnSync(cmd, {
    stdio: ["inherit", "inherit", "inherit"],
  });
  return result.exitCode ?? 1;
}
