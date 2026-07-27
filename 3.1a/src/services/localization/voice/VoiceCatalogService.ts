import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type {
  VoiceCatalogDocument,
  VoiceCatalogEntry,
} from "@/services/localization/voice/types";

const execFileAsync = promisify(execFile);

interface ProcessResult {
  stdout: string;
  stderr: string;
}

export type VoiceCatalogRunner = (
  executable: string,
  args: string[],
) => Promise<ProcessResult>;

interface WindowsVoice {
  Name: string;
  Culture: string;
  Gender: string;
  Enabled: boolean;
}

const WINDOWS_VOICE_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  @($synth.GetInstalledVoices() | ForEach-Object {
    [pscustomobject]@{
      Name = $_.VoiceInfo.Name
      Culture = $_.VoiceInfo.Culture.Name
      Gender = $_.VoiceInfo.Gender.ToString()
      Enabled = $_.Enabled
    }
  }) | ConvertTo-Json -Compress
} finally {
  $synth.Dispose()
}
`.trim();

function gender(value: string): VoiceCatalogEntry["genderMetadata"] {
  const normalized = value.toLowerCase();
  if (normalized === "female") return "female";
  if (normalized === "male") return "male";
  if (normalized === "neutral") return "neutral";
  return "unknown";
}

export default class VoiceCatalogService {
  constructor(
    private readonly runner: VoiceCatalogRunner = async (
      executable,
      args,
    ) => {
      const result = await execFileAsync(executable, args, {
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024,
      });
      return { stdout: result.stdout, stderr: result.stderr };
    },
  ) {}

  async list(
    targetLanguage: "en-US" = "en-US",
  ): Promise<VoiceCatalogDocument> {
    if (process.platform !== "win32") {
      return {
        schemaVersion: "1.0",
        targetLanguage,
        voices: [],
        warnings: [
          "The windows-sapi preview provider is available only on Windows.",
        ],
      };
    }
    const { stdout } = await this.runner("powershell.exe", [
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-Command",
      WINDOWS_VOICE_SCRIPT,
    ]);
    const raw = JSON.parse(stdout.trim()) as WindowsVoice | WindowsVoice[];
    const voices = (Array.isArray(raw) ? raw : [raw])
      .filter(
        (voice) =>
          voice.Enabled &&
          voice.Culture.toLowerCase() === targetLanguage.toLowerCase(),
      )
      .map<VoiceCatalogEntry>((voice) => ({
        provider: "windows-sapi",
        voiceId: voice.Name,
        displayName: voice.Name,
        locale: voice.Culture,
        genderMetadata: gender(voice.Gender),
        styleCapability: [],
        ssmlCapability: false,
        sampleRate: 22050,
        availability: "available",
        licenseNotes:
          "Installed Windows system voice. This audit does not establish commercial redistribution or generated-output rights; legal review is required before production use.",
      }))
      .sort((left, right) => left.voiceId.localeCompare(right.voiceId));
    return {
      schemaVersion: "1.0",
      targetLanguage,
      voices,
      warnings:
        voices.length === 0
          ? ["No installed en-US Windows system voice is available."]
          : [],
    };
  }
}
