import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { resolveMediaExecutable } from "@/services/localization/tts/executables";
import { StructuredTtsError } from "@/services/localization/tts/StructuredTtsProvider";
import type { AudioProbeResult } from "@/services/localization/tts/types";

const execFileAsync = promisify(execFile);

interface ProcessResult {
  stdout: string;
  stderr: string;
}

export type AudioProbeRunner = (
  executable: string,
  args: string[],
) => Promise<ProcessResult>;

export default class AudioContractService {
  constructor(
    private readonly runner: AudioProbeRunner = async (executable, args) => {
      const result = await execFileAsync(executable, args, {
        windowsHide: true,
        timeout: 15_000,
        maxBuffer: 2 * 1024 * 1024,
      });
      return { stdout: result.stdout, stderr: result.stderr };
    },
    private readonly ffprobePath = resolveMediaExecutable("ffprobe"),
  ) {}

  async probe(filePath: string): Promise<AudioProbeResult> {
    const result = await this.inspect(filePath);
    if (path.extname(filePath).toLowerCase() !== ".wav") {
      throw new StructuredTtsError(
        "OUTPUT_CONTRACT_FAILED",
        "Structured TTS output must use the .wav extension.",
      );
    }
    if (
      !result.formatName.split(",").includes("wav") ||
      result.codec !== "pcm_s16le" ||
      result.sampleRate !== 48000 ||
      result.channels !== 1
    ) {
      throw new StructuredTtsError(
        "OUTPUT_CONTRACT_FAILED",
        `Expected WAV/pcm_s16le/48000Hz/mono, received ${result.formatName || "unknown"}/${result.codec || "unknown"}/${result.sampleRate || "unknown"}Hz/${result.channels || "unknown"}ch.`,
      );
    }
    return result;
  }

  async inspect(filePath: string): Promise<AudioProbeResult> {
    let stdout: string;
    try {
      ({ stdout } = await this.runner(this.ffprobePath, [
        "-v",
        "error",
        "-show_entries",
        "format=format_name,duration:stream=codec_type,codec_name,sample_rate,channels",
        "-of",
        "json",
        filePath,
      ]));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new StructuredTtsError(
        "OUTPUT_CONTRACT_FAILED",
        `ffprobe failed: ${message}`,
      );
    }
    let parsed: {
      format?: { format_name?: string; duration?: string | number };
      streams?: Array<{
        codec_type?: string;
        codec_name?: string;
        sample_rate?: string | number;
        channels?: number;
      }>;
    };
    try {
      parsed = JSON.parse(stdout) as typeof parsed;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new StructuredTtsError(
        "OUTPUT_CONTRACT_FAILED",
        `ffprobe returned invalid JSON: ${message}`,
      );
    }
    const audio = parsed.streams?.find(
      (stream) => stream.codec_type === "audio",
    );
    const result: AudioProbeResult = {
      formatName: parsed.format?.format_name ?? "",
      codec: audio?.codec_name ?? "",
      sampleRate: Number(audio?.sample_rate),
      channels: Number(audio?.channels),
      duration: Number(parsed.format?.duration),
    };
    if (
      !result.formatName ||
      !result.codec ||
      !Number.isFinite(result.sampleRate) ||
      result.sampleRate <= 0 ||
      !Number.isFinite(result.channels) ||
      result.channels <= 0 ||
      !Number.isFinite(result.duration) ||
      result.duration <= 0
    ) {
      throw new StructuredTtsError(
        "OUTPUT_CONTRACT_FAILED",
        "ffprobe did not find a complete positive-duration audio stream.",
      );
    }
    return {
      ...result,
      duration: Number(result.duration.toFixed(6)),
    };
  }
}
