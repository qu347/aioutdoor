import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  StructuredTtsError,
  type StructuredTtsProvider,
} from "@/services/localization/tts/StructuredTtsProvider";
import type {
  ProductionVoiceCatalogEntry,
  ProviderSynthesisArtifact,
  StructuredTtsLocale,
  StructuredTtsRequest,
} from "@/services/localization/tts/types";

const OUTPUT_FORMAT = "riff-48khz-16bit-mono-pcm" as const;
const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_MAX_RETRIES = 2;

interface AzureVoice {
  DisplayName?: string;
  LocalName?: string;
  ShortName?: string;
  Gender?: string;
  Locale?: string;
  SampleRateHertz?: string;
  StyleList?: string[];
}

export interface AzureStructuredTtsConfig {
  key: string;
  region: string;
  endpoint: string;
  timeoutMs: number;
  maxRetries: number;
}

export type AzureFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

type Delay = (milliseconds: number) => Promise<void>;

function cleanEndpoint(endpoint: string): string {
  return endpoint.replace(/\/+$/u, "");
}

function normalizeGender(
  value: string | undefined,
): "female" | "male" | "neutral" | "unknown" {
  const normalized = value?.trim().toLowerCase();
  if (normalized === "female" || normalized === "male") {
    return normalized;
  }
  if (normalized === "neutral") {
    return "neutral";
  }
  return "unknown";
}

function escapeXml(value: string): string {
  return value
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;")
    .replace(/'/gu, "&apos;");
}

function rateValue(value: number | null): string | null {
  if (value === null) {
    return null;
  }
  if (!Number.isFinite(value) || value < 0.5 || value > 2) {
    throw new StructuredTtsError(
      "INVALID_PARAMETER",
      "speakingRate must be between 0.5 and 2.0.",
    );
  }
  const percent = Math.round((value - 1) * 100);
  return `${percent >= 0 ? "+" : ""}${percent}%`;
}

function pitchValue(value: number | null): string | null {
  if (value === null) {
    return null;
  }
  if (!Number.isFinite(value) || value < -20 || value > 20) {
    throw new StructuredTtsError(
      "INVALID_PARAMETER",
      "pitch must be between -20 and 20 semitones.",
    );
  }
  return `${value >= 0 ? "+" : ""}${value}st`;
}

function buildSsml(
  request: StructuredTtsRequest,
  supportedStyles: string[],
): string {
  const text = escapeXml(request.text.trim());
  const rate = rateValue(request.speakingRate);
  const pitch = pitchValue(request.pitch);
  let content = text;
  if (rate !== null || pitch !== null) {
    const attributes = [
      rate === null ? "" : ` rate="${rate}"`,
      pitch === null ? "" : ` pitch="${pitch}"`,
    ].join("");
    content = `<prosody${attributes}>${content}</prosody>`;
  }
  if (request.style !== null) {
    if (!supportedStyles.includes(request.style)) {
      throw new StructuredTtsError(
        "STYLE_UNSUPPORTED",
        `Voice ${request.voiceId} does not support style ${request.style}.`,
      );
    }
    content = `<mstts:express-as style="${escapeXml(request.style)}">${content}</mstts:express-as>`;
  }
  return [
    '<speak version="1.0"',
    ' xmlns="http://www.w3.org/2001/10/synthesis"',
    ' xmlns:mstts="https://www.w3.org/2001/mstts"',
    ` xml:lang="${request.targetLanguage}">`,
    `<voice name="${escapeXml(request.voiceId)}">${content}</voice>`,
    "</speak>",
  ].join("");
}

function retryAfterMilliseconds(response: Response, attempt: number): number {
  const raw = response.headers.get("retry-after");
  if (raw) {
    const seconds = Number(raw);
    if (Number.isFinite(seconds)) {
      return Math.min(Math.max(seconds * 1000, 0), 5000);
    }
    const dateDelay = Date.parse(raw) - Date.now();
    if (Number.isFinite(dateDelay)) {
      return Math.min(Math.max(dateDelay, 0), 5000);
    }
  }
  return Math.min(500 * 2 ** attempt, 5000);
}

export default class AzureStructuredTtsProvider
  implements StructuredTtsProvider
{
  readonly id = "azure-speech" as const;
  readonly defaultModel = "azure-neural-tts";
  private allVoicesPromise: Promise<AzureVoice[]> | null = null;

  constructor(
    private readonly config: AzureStructuredTtsConfig = AzureStructuredTtsProvider.fromEnvironment(),
    private readonly fetcher: AzureFetch = fetch,
    private readonly delay: Delay = async (milliseconds) => {
      await new Promise((resolve) => setTimeout(resolve, milliseconds));
    },
  ) {}

  static fromEnvironment(): AzureStructuredTtsConfig {
    const key = process.env.AZURE_SPEECH_KEY?.trim() ?? "";
    const region = process.env.AZURE_SPEECH_REGION?.trim() ?? "";
    const configuredEndpoint =
      process.env.AZURE_SPEECH_ENDPOINT?.trim() ?? "";
    return {
      key,
      region,
      endpoint: configuredEndpoint
        ? cleanEndpoint(configuredEndpoint)
        : region
          ? `https://${region}.tts.speech.microsoft.com`
          : "",
      timeoutMs: DEFAULT_TIMEOUT_MS,
      maxRetries: DEFAULT_MAX_RETRIES,
    };
  }

  isConfigured(): boolean {
    return Boolean(this.config.key && this.config.endpoint);
  }

  async listVoices(
    locale: StructuredTtsLocale,
  ): Promise<ProductionVoiceCatalogEntry[]> {
    const voices = await this.fetchAllVoices();
    return voices
      .filter(
        (voice) =>
          voice.Locale === locale &&
          typeof voice.ShortName === "string" &&
          voice.ShortName.length > 0,
      )
      .map((voice): ProductionVoiceCatalogEntry => ({
        provider: this.id,
        voiceId: voice.ShortName!,
        displayName:
          voice.LocalName?.trim() ||
          voice.DisplayName?.trim() ||
          voice.ShortName!,
        locale: voice.Locale!,
        genderMetadata: normalizeGender(voice.Gender),
        styleCapability: (voice.StyleList?.length ?? 0) > 0,
        supportedStyles: [...(voice.StyleList ?? [])].sort(),
        ssmlCapability: true,
        rateCapability: true,
        pitchCapability: true,
        outputFormat: {
          container: "wav",
          codec: "pcm_s16le",
          sampleRate: 48000,
          channels: 1,
          providerRequestFormat: OUTPUT_FORMAT,
        },
        availability: "available",
        productionApproved: false,
        source: "provider-live",
        localeCapability: "verified",
        licenseNotes:
          "Prebuilt Azure voice; production use remains subject to the Azure subscription terms, Acceptable Use Policy, and Speech TTS code of conduct.",
      }))
      .sort((left, right) => left.voiceId.localeCompare(right.voiceId));
  }

  async synthesize(
    request: StructuredTtsRequest,
    outputPath: string,
  ): Promise<ProviderSynthesisArtifact> {
    if (request.targetLanguage !== "en-US") {
      throw new StructuredTtsError(
        "VOICE_LOCALE_MISMATCH",
        `Unsupported target language: ${request.targetLanguage}`,
      );
    }
    if (request.text.trim().length === 0 || request.text.length > 1000) {
      throw new StructuredTtsError(
        "INVALID_PARAMETER",
        "Structured TTS text must contain 1 to 1000 characters.",
      );
    }
    const voices = await this.fetchAllVoices();
    const voice = voices.find(
      (candidate) => candidate.ShortName === request.voiceId,
    );
    if (!voice) {
      throw new StructuredTtsError(
        "VOICE_NOT_FOUND",
        `Azure voice does not exist: ${request.voiceId}`,
      );
    }
    if (voice.Locale !== request.targetLanguage) {
      throw new StructuredTtsError(
        "VOICE_LOCALE_MISMATCH",
        `Voice ${request.voiceId} uses locale ${voice.Locale ?? "unknown"}, not ${request.targetLanguage}.`,
      );
    }
    const ssml = buildSsml(request, voice.StyleList ?? []);
    const response = await this.request(
      `${cleanEndpoint(this.config.endpoint)}/cognitiveservices/v1`,
      {
        method: "POST",
        headers: {
          "Ocp-Apim-Subscription-Key": this.config.key,
          "Content-Type": "application/ssml+xml",
          "X-Microsoft-OutputFormat": OUTPUT_FORMAT,
          Accept: "audio/wav",
          "User-Agent": "ToonFlow-Structured-TTS/1.0",
        },
        body: ssml,
      },
    );
    if (!response.ok) {
      throw await this.responseError(response, "synthesis");
    }
    const audio = Buffer.from(await response.arrayBuffer());
    if (audio.length < 44) {
      throw new StructuredTtsError(
        "PROVIDER_REQUEST_FAILED",
        "Azure returned an empty or incomplete audio response.",
      );
    }
    await mkdir(path.dirname(outputPath), { recursive: true });
    await writeFile(outputPath, audio);
    return {
      provider: this.id,
      model: request.model ?? this.defaultModel,
      rawOutputPath: outputPath,
      traceId:
        response.headers.get("x-requestid") ??
        response.headers.get("x-microsoft-requestid"),
      requestParameters: {
        provider: this.id,
        model: request.model ?? this.defaultModel,
        input: request.text.trim(),
        voice: request.voiceId,
        response_format: "wav",
        sample_rate: 48000,
        speed: request.speakingRate ?? 1,
        gain: request.gain ?? 0,
        stream: false,
      },
    };
  }

  private async fetchAllVoices(): Promise<AzureVoice[]> {
    this.assertConfigured();
    if (!this.allVoicesPromise) {
      this.allVoicesPromise = this.loadAllVoices().catch((error) => {
        this.allVoicesPromise = null;
        throw error;
      });
    }
    return this.allVoicesPromise;
  }

  private async loadAllVoices(): Promise<AzureVoice[]> {
    const response = await this.request(
      `${cleanEndpoint(this.config.endpoint)}/cognitiveservices/voices/list`,
      {
        method: "GET",
        headers: {
          "Ocp-Apim-Subscription-Key": this.config.key,
          Accept: "application/json",
        },
      },
    );
    if (!response.ok) {
      throw await this.responseError(response, "voice catalog");
    }
    const body = (await response.json()) as unknown;
    if (!Array.isArray(body)) {
      throw new StructuredTtsError(
        "PROVIDER_REQUEST_FAILED",
        "Azure voice catalog response was not an array.",
      );
    }
    return body as AzureVoice[];
  }

  private assertConfigured(): void {
    if (!this.isConfigured()) {
      throw new StructuredTtsError(
        "PROVIDER_NOT_CONFIGURED",
        "Azure Speech is not configured. Set AZURE_SPEECH_KEY and AZURE_SPEECH_REGION (or AZURE_SPEECH_ENDPOINT).",
      );
    }
  }

  private async request(
    url: string,
    init: RequestInit,
  ): Promise<Response> {
    this.assertConfigured();
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.config.maxRetries; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        this.config.timeoutMs,
      );
      try {
        const response = await this.fetcher(url, {
          ...init,
          signal: controller.signal,
        });
        if (
          (response.status === 429 || response.status >= 500) &&
          attempt < this.config.maxRetries
        ) {
          await this.delay(retryAfterMilliseconds(response, attempt));
          continue;
        }
        return response;
      } catch (error) {
        lastError = error;
        if (attempt < this.config.maxRetries) {
          await this.delay(Math.min(500 * 2 ** attempt, 5000));
          continue;
        }
      } finally {
        clearTimeout(timeout);
      }
    }
    const timedOut =
      lastError instanceof Error &&
      (lastError.name === "AbortError" ||
        /aborted|timeout/iu.test(lastError.message));
    throw new StructuredTtsError(
      timedOut ? "PROVIDER_TIMEOUT" : "PROVIDER_REQUEST_FAILED",
      timedOut
        ? `Azure Speech request timed out after ${this.config.timeoutMs}ms.`
        : `Azure Speech request failed: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
      true,
    );
  }

  private async responseError(
    response: Response,
    operation: string,
  ): Promise<StructuredTtsError> {
    const raw = (await response.text()).slice(0, 500);
    const detail = raw.replaceAll(this.config.key, "[REDACTED]").trim();
    const suffix = detail ? `: ${detail}` : "";
    if (response.status === 429) {
      return new StructuredTtsError(
        "PROVIDER_RATE_LIMITED",
        `Azure ${operation} was rate limited after bounded retries${suffix}`,
        true,
        response.status,
      );
    }
    return new StructuredTtsError(
      "PROVIDER_REQUEST_FAILED",
      `Azure ${operation} failed with HTTP ${response.status}${suffix}`,
      response.status >= 500,
      response.status,
    );
  }
}

export { buildSsml };
