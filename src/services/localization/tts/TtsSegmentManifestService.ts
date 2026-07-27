import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import type {
  TtsDurationFitReport,
  TtsSegmentManifest,
} from "@/services/localization/tts/types";

function redactStrings(value: unknown, secret: string): unknown {
  if (!secret) {
    return value;
  }
  if (typeof value === "string") {
    return value.replaceAll(secret, "[REDACTED]");
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactStrings(item, secret));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        redactStrings(item, secret),
      ]),
    );
  }
  return value;
}

export default class TtsSegmentManifestService {
  async write(
    outputDirectory: string,
    manifest: TtsSegmentManifest,
    fitReport: TtsDurationFitReport,
  ): Promise<{ manifestFile: string; fitReportFile: string }> {
    await mkdir(outputDirectory, { recursive: true });
    const manifestFile = path.join(
      outputDirectory,
      "tts-segment-manifest.json",
    );
    const fitReportFile = path.join(
      outputDirectory,
      "tts-duration-fit-report.json",
    );
    const secret = process.env.SILICONFLOW_API_KEY?.trim() ?? "";
    const safeManifest = redactStrings(manifest, secret);
    const safeFitReport = redactStrings(fitReport, secret);
    const manifestJson = `${JSON.stringify(safeManifest, null, 2)}\n`;
    const fitReportJson = `${JSON.stringify(safeFitReport, null, 2)}\n`;
    if (
      secret &&
      (manifestJson.includes(secret) || fitReportJson.includes(secret))
    ) {
      throw new Error(
        "Refusing to write a TTS artifact that contains SILICONFLOW_API_KEY.",
      );
    }
    await Promise.all([
      writeFile(manifestFile, manifestJson, "utf8"),
      writeFile(fitReportFile, fitReportJson, "utf8"),
    ]);
    return { manifestFile, fitReportFile };
  }
}
