import { execFile } from "node:child_process";
import { access } from "node:fs/promises";
import { promisify } from "node:util";
import type {
  MediaProbeResult,
  MediaProbeSuccess,
} from "@/services/localization/media/types";

const execFileAsync = promisify(execFile);

interface ProbeRunnerResult {
  stdout: string;
  stderr: string;
}

export type ProbeRunner = (
  executable: string,
  args: string[],
) => Promise<ProbeRunnerResult>;

function parseFrameRate(value: unknown): number | null {
  if (typeof value !== "string" || value.length === 0) return null;
  const [numeratorRaw, denominatorRaw] = value.split("/");
  const numerator = Number(numeratorRaw);
  const denominator =
    denominatorRaw === undefined ? 1 : Number(denominatorRaw);
  if (
    !Number.isFinite(numerator) ||
    !Number.isFinite(denominator) ||
    denominator === 0
  ) {
    return null;
  }
  return numerator / denominator;
}

function optionalNumber(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export default class MediaProbeService {
  constructor(
    private readonly ffprobePath =
      process.env.FFPROBE_PATH?.trim() || "ffprobe",
    private readonly runner: ProbeRunner = async (executable, args) => {
      const result = await execFileAsync(executable, args, {
        windowsHide: true,
        maxBuffer: 4 * 1024 * 1024,
      });
      return { stdout: result.stdout, stderr: result.stderr };
    },
  ) {}

  async probe(filePath: string): Promise<MediaProbeResult> {
    try {
      await access(filePath);
    } catch {
      return {
        ok: false,
        filePath,
        errorCode: "MEDIA_FILE_MISSING",
        errorMessage: `Media file does not exist: ${filePath}`,
      };
    }

    try {
      const { stdout } = await this.runner(this.ffprobePath, [
        "-v",
        "error",
        "-show_entries",
        "format=duration:stream=codec_type,codec_name,width,height,r_frame_rate,sample_rate",
        "-of",
        "json",
        filePath,
      ]);
      const parsed = JSON.parse(stdout) as {
        format?: { duration?: string | number };
        streams?: Array<{
          codec_type?: string;
          codec_name?: string;
          width?: number;
          height?: number;
          r_frame_rate?: string;
          sample_rate?: string | number;
        }>;
      };
      const duration = optionalNumber(parsed.format?.duration);
      if (duration === null || duration < 0) {
        throw new Error("ffprobe returned no finite media duration");
      }
      const video = parsed.streams?.find(
        (stream) => stream.codec_type === "video",
      );
      const audio = parsed.streams?.find(
        (stream) => stream.codec_type === "audio",
      );
      const result: MediaProbeSuccess = {
        ok: true,
        filePath,
        duration,
        videoCodec: video?.codec_name ?? null,
        audioCodec: audio?.codec_name ?? null,
        width: optionalNumber(video?.width),
        height: optionalNumber(video?.height),
        frameRate: parseFrameRate(video?.r_frame_rate),
        sampleRate: optionalNumber(audio?.sample_rate),
      };
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        filePath,
        errorCode: "MEDIA_PROBE_FAILED",
        errorMessage: `ffprobe failed for ${filePath}: ${message}`,
      };
    }
  }
}
