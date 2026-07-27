import { execFile } from "node:child_process";
import { access, mkdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import VoiceCatalogService from "@/services/localization/voice/VoiceCatalogService";
import { resolveMediaExecutable } from "@/services/localization/tts/executables";
import type {
  VoicePreviewRequest,
  VoicePreviewResult,
} from "@/services/localization/voice/types";

const execFileAsync = promisify(execFile);

interface ProcessResult {
  stdout: string;
  stderr: string;
}

export type VoicePreviewRunner = (
  executable: string,
  args: string[],
) => Promise<ProcessResult>;

interface PreviewCatalog {
  list(targetLanguage: "en-US"): ReturnType<VoiceCatalogService["list"]>;
}

function encodedValue(value: string): string {
  return Buffer.from(value, "utf8").toString("base64");
}

function synthesisScript(request: VoicePreviewRequest): string {
  return `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$Text = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${encodedValue(request.text.trim())}'))
$Voice = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${encodedValue(request.voiceId)}'))
$OutputFile = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${encodedValue(request.outputFile)}'))
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $synth.SelectVoice($Voice)
  $synth.SetOutputToWaveFile($OutputFile)
  $synth.Speak($Text)
} finally {
  $synth.Dispose()
}
`.trim();
}

function failed(
  request: VoicePreviewRequest,
  errorCode: string,
  errorMessage: string,
): VoicePreviewResult {
  return {
    status: "failed",
    projectId: request.projectId,
    episodeId: request.episodeId,
    characterId: request.characterId,
    characterName: request.characterName,
    dialogueId: request.dialogueId,
    text: request.text,
    provider: request.provider,
    voiceId: request.voiceId,
    targetLanguage: request.targetLanguage,
    outputFile: request.outputFile,
    parameters: {
      style: request.style,
      speakingRate: request.speakingRate,
      pitch: request.pitch,
    },
    format: "wav",
    codec: null,
    sampleRate: null,
    channels: null,
    duration: null,
    errorCode,
    errorMessage,
    warnings: [],
    whisperxUsed: false,
    asrUsed: false,
  };
}

export default class VoicePreviewService {
  constructor(
    private readonly catalog: PreviewCatalog = new VoiceCatalogService(),
    private readonly synthRunner: VoicePreviewRunner = async (
      executable,
      args,
    ) => {
      const result = await execFileAsync(executable, args, {
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024,
      });
      return { stdout: result.stdout, stderr: result.stderr };
    },
    private readonly probeRunner: VoicePreviewRunner = async (
      executable,
      args,
    ) => {
      const result = await execFileAsync(executable, args, {
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024,
      });
      return { stdout: result.stdout, stderr: result.stderr };
    },
    private readonly ffprobePath = resolveMediaExecutable("ffprobe"),
  ) {}

  async create(request: VoicePreviewRequest): Promise<VoicePreviewResult> {
    if (request.provider !== "windows-sapi") {
      return failed(
        request,
        "PROVIDER_UNAVAILABLE",
        `Preview provider is not available: ${request.provider}`,
      );
    }
    if (
      request.style !== null ||
      request.speakingRate !== null ||
      request.pitch !== null
    ) {
      return failed(
        request,
        "UNSUPPORTED_PARAMETER",
        "The windows-sapi preview adapter does not expose style, speakingRate, or pitch.",
      );
    }
    const text = request.text.trim();
    if (text.length === 0 || text.length > 500) {
      return failed(
        request,
        "INVALID_PREVIEW_TEXT",
        "Preview text must contain 1 to 500 characters.",
      );
    }

    try {
      const catalog = await this.catalog.list(request.targetLanguage);
      const voice = catalog.voices.find(
        (candidate) =>
          candidate.provider === request.provider &&
          candidate.voiceId === request.voiceId &&
          candidate.locale === request.targetLanguage &&
          candidate.availability === "available",
      );
      if (!voice) {
        return failed(
          request,
          "VOICE_UNAVAILABLE",
          "The requested voice is unavailable for the target language.",
        );
      }
      await mkdir(path.dirname(request.outputFile), { recursive: true });
      const encodedScript = Buffer.from(
        synthesisScript(request),
        "utf16le",
      ).toString("base64");
      await this.synthRunner("powershell.exe", [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-EncodedCommand",
        encodedScript,
      ]);
      await access(request.outputFile);
      const { stdout } = await this.probeRunner(this.ffprobePath, [
        "-v",
        "error",
        "-show_entries",
        "format=duration:stream=codec_type,codec_name,sample_rate,channels",
        "-of",
        "json",
        request.outputFile,
      ]);
      const probe = JSON.parse(stdout) as {
        format?: { duration?: string | number };
        streams?: Array<{
          codec_type?: string;
          codec_name?: string;
          sample_rate?: string | number;
          channels?: number;
        }>;
      };
      const audio = probe.streams?.find(
        (stream) => stream.codec_type === "audio",
      );
      const duration = Number(probe.format?.duration);
      const sampleRate = Number(audio?.sample_rate);
      if (!audio || !Number.isFinite(duration) || duration <= 0) {
        throw new Error("ffprobe did not find a valid audio stream.");
      }
      return {
        status: "completed",
        projectId: request.projectId,
        episodeId: request.episodeId,
        characterId: request.characterId,
        characterName: request.characterName,
        dialogueId: request.dialogueId,
        text,
        provider: request.provider,
        voiceId: request.voiceId,
        targetLanguage: request.targetLanguage,
        outputFile: request.outputFile,
        parameters: {
          style: request.style,
          speakingRate: request.speakingRate,
          pitch: request.pitch,
        },
        format: "wav",
        codec: audio.codec_name ?? null,
        sampleRate: Number.isFinite(sampleRate) ? sampleRate : null,
        channels:
          typeof audio.channels === "number" ? audio.channels : null,
        duration: Number(duration.toFixed(6)),
        errorCode: null,
        errorMessage: null,
        warnings:
          duration < 3 || duration > 8
            ? [
                `Measured preview duration ${duration.toFixed(3)}s is outside the requested 3-8 second review window.`,
              ]
            : [],
        whisperxUsed: false,
        asrUsed: false,
      };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : String(error);
      return failed(request, "PREVIEW_GENERATION_FAILED", message);
    }
  }
}
