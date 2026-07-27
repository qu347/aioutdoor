import { execFile } from "node:child_process";
import { access, mkdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { MediaProbeSuccess } from "@/services/localization/media/types";
import MediaProbeService from "@/services/localization/media/MediaProbeService";

const execFileAsync = promisify(execFile);

function ffmpegSubtitlePath(filePath: string): string {
  return filePath
    .replace(/\\/g, "/")
    .replace(/^([A-Za-z]):/, "$1\\:")
    .replace(/'/g, "'\\\\''");
}

export interface SubtitleRenderResult {
  outputFile: string;
  inputProbe: MediaProbeSuccess;
  outputProbe: MediaProbeSuccess;
  audioPreserved: boolean;
}

export default class SubtitleVideoRenderer {
  constructor(
    private readonly ffmpegPath =
      process.env.FFMPEG_PATH?.trim() || "ffmpeg",
    private readonly probeService = new MediaProbeService(),
  ) {}

  async render(
    inputVideo: string,
    subtitleFile: string,
    outputFile: string,
  ): Promise<SubtitleRenderResult> {
    await Promise.all([access(inputVideo), access(subtitleFile)]);
    const inputProbe = await this.probeService.probe(inputVideo);
    if (!inputProbe.ok) throw new Error(inputProbe.errorMessage);
    await mkdir(path.dirname(outputFile), { recursive: true });

    const subtitleFilter =
      `subtitles=filename='${ffmpegSubtitlePath(subtitleFile)}':` +
      "force_style='FontName=Microsoft YaHei,FontSize=18,PrimaryColour=&H00FFFFFF,OutlineColour=&H90000000,BorderStyle=1,Outline=2,Shadow=0,Alignment=2,MarginV=150'";
    await execFileAsync(
      this.ffmpegPath,
      [
        "-y",
        "-i",
        inputVideo,
        "-vf",
        subtitleFilter,
        "-map",
        "0:v:0",
        "-map",
        "0:a?",
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "18",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "copy",
        "-movflags",
        "+faststart",
        outputFile,
      ],
      {
        windowsHide: true,
        maxBuffer: 16 * 1024 * 1024,
      },
    );
    const outputProbe = await this.probeService.probe(outputFile);
    if (!outputProbe.ok) throw new Error(outputProbe.errorMessage);
    if (!outputProbe.videoCodec) {
      throw new Error("Rendered file has no video stream.");
    }
    if (inputProbe.audioCodec && !outputProbe.audioCodec) {
      throw new Error("Rendered file lost the input audio stream.");
    }
    return {
      outputFile,
      inputProbe,
      outputProbe,
      audioPreserved:
        inputProbe.audioCodec === null ||
        inputProbe.audioCodec === outputProbe.audioCodec,
    };
  }
}
