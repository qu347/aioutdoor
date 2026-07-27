import { execFile } from "node:child_process";
import { promisify } from "node:util";
import AudioContractService from "@/services/localization/tts/AudioContractService";
import { resolveMediaExecutable } from "@/services/localization/tts/executables";
import { StructuredTtsError } from "@/services/localization/tts/StructuredTtsProvider";
import type { AudioProbeResult } from "@/services/localization/tts/types";

const execFileAsync = promisify(execFile);

interface ProcessResult {
  stdout: string;
  stderr: string;
}

export type AudioNormalizationRunner = (
  executable: string,
  args: string[],
) => Promise<ProcessResult>;

export interface AudioInspector {
  inspect(filePath: string): Promise<AudioProbeResult>;
  probe(filePath: string): Promise<AudioProbeResult>;
}

export default class AudioNormalizationService {
  constructor(
    private readonly audioContract: AudioInspector = new AudioContractService(),
    private readonly runner: AudioNormalizationRunner = async (
      executable,
      args,
    ) => {
      const result = await execFileAsync(executable, args, {
        windowsHide: true,
        timeout: 30_000,
        maxBuffer: 2 * 1024 * 1024,
      });
      return { stdout: result.stdout, stderr: result.stderr };
    },
    private readonly ffmpegPath = resolveMediaExecutable("ffmpeg"),
  ) {}

  async normalize(
    inputPath: string,
    outputPath: string,
  ): Promise<{ raw: AudioProbeResult; normalized: AudioProbeResult }> {
    const raw = await this.audioContract.inspect(inputPath);
    try {
      await this.runner(this.ffmpegPath, [
        "-y",
        "-v",
        "error",
        "-i",
        inputPath,
        "-ar",
        "48000",
        "-ac",
        "1",
        "-c:a",
        "pcm_s16le",
        outputPath,
      ]);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new StructuredTtsError(
        "OUTPUT_CONTRACT_FAILED",
        `FFmpeg normalization failed: ${detail}`,
      );
    }
    const normalized = await this.audioContract.probe(outputPath);
    return { raw, normalized };
  }
}
