import fs from "node:fs";
import path from "node:path";
import fg from "fast-glob";

export type MediaExecutable = "ffmpeg" | "ffprobe";

function executableEnvName(name: MediaExecutable): string {
  return `${name.toUpperCase()}_PATH`;
}

function winGetCandidates(name: MediaExecutable): string[] {
  if (process.platform !== "win32") {
    return [];
  }
  const localAppData = process.env.LOCALAPPDATA?.trim();
  if (!localAppData) {
    return [];
  }
  const packages = path.join(localAppData, "Microsoft", "WinGet", "Packages");
  if (!fs.existsSync(packages)) {
    return [];
  }
  const pattern = path
    .join(
      packages,
      "Gyan.FFmpeg_*",
      "*",
      "bin",
      `${name}.exe`,
    )
    .replace(/\\/g, "/");
  return fg.sync(pattern, { absolute: true, onlyFiles: true }).sort().reverse();
}

export function resolveMediaExecutable(name: MediaExecutable): string {
  const configured = process.env[executableEnvName(name)]?.trim();
  if (configured && fs.existsSync(configured)) {
    return path.resolve(configured);
  }
  return winGetCandidates(name)[0] ?? name;
}
