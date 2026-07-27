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
  StructuredTtsPublicRequestParameters,
  StructuredTtsRequest,
} from "@/services/localization/tts/types";

export const SILICONFLOW_BASE_URL = "https://api.siliconflow.cn/v1";
export const SILICONFLOW_DEFAULT_MODEL = "FunAudioLLM/CosyVoice2-0.5B";
export const SILICONFLOW_PRESET_VOICES = [
  ["alex", "Alex", "male"],
  ["benjamin", "Benjamin", "male"],
  ["charles", "Charles", "male"],
  ["david", "David", "male"],
  ["anna", "Anna", "female"],
  ["bella", "Bella", "female"],
  ["claire", "Claire", "female"],
  ["diana", "Diana", "female"],
] as const;

const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_MAX_RETRIES = 2;

export interface SiliconFlowStructuredTtsConfig {
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
  maxRetries: number;
}

export type SiliconFlowFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

type Delay = (milliseconds: number) => Promise<void>;

function cleanBaseUrl(value: string): string {
  return value.replace(/\/+$/u, "");
}

function retryDelay(response: Response, attempt: number): number {
  const raw = response.headers.get("retry-after");
  const seconds = raw === null ? Number.NaN : Number(raw);
  if (Number.isFinite(seconds)) {
    return Math.min(Math.max(seconds * 1000, 0), 5000);
  }
  return Math.min(500 * 2 ** attempt, 5000);
}

function safeMessage(message: string, apiKey: string): string {
  return apiKey ? message.replaceAll(apiKey, "[REDACTED]") : message;
}

export default class SiliconFlowStructuredTtsProvider
  implements StructuredTtsProvider
{
  readonly id = "siliconflow" as const;
  readonly defaultModel = SILICONFLOW_DEFAULT_MODEL;

  constructor(
    private readonly config: SiliconFlowStructuredTtsConfig = SiliconFlowStructuredTtsProvider.fromEnvironment(),
    private readonly fetcher: SiliconFlowFetch = fetch,
    private readonly delay: Delay = async (milliseconds) => {
      await new Promise((resolve) => setTimeout(resolve, milliseconds));
    },
  ) {}

  static fromEnvironment(): SiliconFlowStructuredTtsConfig {
    return {
      apiKey: process.env.SILICONFLOW_API_KEY?.trim() ?? "",
      baseUrl: SILICONFLOW_BASE_URL,
      timeoutMs: DEFAULT_TIMEOUT_MS,
      maxRetries: DEFAULT_MAX_RETRIES,
    };
  }

  isConfigured(): boolean {
    return this.config.apiKey.length > 0;
  }

  async listVoices(
    _locale: StructuredTtsLocale,
  ): Promise<ProductionVoiceCatalogEntry[]> {
    return SILICONFLOW_PRESET_VOICES.map(
      ([shortName, displayName, genderMetadata]) => ({
        provider: this.id,
        voiceId: `${this.defaultModel}:${shortName}`,
        displayName,
        locale: "en-US",
        genderMetadata,
        styleCapability: true,
        supportedStyles: ["natural-language-emotion-prompt"],
        ssmlCapability: false,
        rateCapability: true,
        pitchCapability: false,
        outputFormat: {
          container: "wav",
          codec: "pcm_s16le",
          sampleRate: 48000,
          channels: 1,
          providerRequestFormat:
            "wav/44100Hz; normalized by FFmpeg to the ToonFlow contract",
        },
        availability: "available",
        productionApproved: false,
        source: "provider-preset",
        localeCapability: "needs-real-preview-validation",
        licenseNotes:
          "Provider preset; commercial use must be confirmed against the active SiliconFlow service terms and model-specific terms before production.",
      }),
    );
  }

  async synthesize(
    request: StructuredTtsRequest,
    outputPath: string,
  ): Promise<ProviderSynthesisArtifact> {
    this.assertConfigured();
    if (request.targetLanguage !== "en-US") {
      throw new StructuredTtsError(
        "VOICE_LOCALE_MISMATCH",
        `Unsupported target language: ${request.targetLanguage}`,
      );
    }
    const text = request.text.trim();
    if (!text) {
      throw new StructuredTtsError(
        "INVALID_PARAMETER",
        "English input text must not be empty.",
      );
    }
    if (text.length > 1000) {
      throw new StructuredTtsError(
        "INVALID_PARAMETER",
        "Structured TTS text must not exceed 1000 characters.",
      );
    }
    const validVoiceIds = new Set(
      SILICONFLOW_PRESET_VOICES.map(
        ([shortName]) => `${this.defaultModel}:${shortName}`,
      ),
    );
    if (!validVoiceIds.has(request.voiceId)) {
      throw new StructuredTtsError(
        "VOICE_NOT_FOUND",
        `SiliconFlow preset voice does not exist: ${request.voiceId}`,
      );
    }
    const model = request.model ?? this.defaultModel;
    if (model !== this.defaultModel) {
      throw new StructuredTtsError(
        "INVALID_PARAMETER",
        `Unsupported production preview model: ${model}`,
      );
    }
    const speed = request.speakingRate ?? 1;
    const gain = request.gain ?? 0;
    if (!Number.isFinite(speed) || speed < 0.25 || speed > 4) {
      throw new StructuredTtsError(
        "INVALID_PARAMETER",
        "speed must be between 0.25 and 4.",
      );
    }
    if (!Number.isFinite(gain) || gain < -10 || gain > 10) {
      throw new StructuredTtsError(
        "INVALID_PARAMETER",
        "gain must be between -10 and 10.",
      );
    }
    if (request.pitch !== null) {
      throw new StructuredTtsError(
        "INVALID_PARAMETER",
        "SiliconFlow CosyVoice2 does not expose a pitch parameter.",
      );
    }
    const responseFormat = request.responseFormat ?? "wav";
    const sampleRate = request.sampleRate ?? 44100;
    const stream = request.stream ?? false;
    if (responseFormat !== "wav" || sampleRate !== 44100 || stream) {
      throw new StructuredTtsError(
        "INVALID_PARAMETER",
        "Production previews require response_format=wav, sample_rate=44100, and stream=false.",
      );
    }
    const input = request.style
      ? `${request.style.trim()}<|endofprompt|>${text}`
      : text;
    const publicParameters: StructuredTtsPublicRequestParameters = {
      provider: this.id,
      model,
      input,
      voice: request.voiceId,
      response_format: responseFormat,
      sample_rate: sampleRate,
      speed,
      gain,
      stream,
    };
    const { response, retryCount } = await this.request({
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.config.apiKey}`,
        "Content-Type": "application/json",
        Accept: "audio/wav",
      },
      body: JSON.stringify({
        model,
        input,
        voice: request.voiceId,
        response_format: responseFormat,
        sample_rate: sampleRate,
        speed,
        gain,
        stream,
      }),
    });
    if (!response.ok) {
      throw await this.responseError(response, retryCount);
    }
    const audio = Buffer.from(await response.arrayBuffer());
    if (audio.length < 44) {
      throw new StructuredTtsError(
        "PROVIDER_REQUEST_FAILED",
        "SiliconFlow returned an empty or incomplete audio response.",
      );
    }
    await mkdir(path.dirname(outputPath), { recursive: true });
    await writeFile(outputPath, audio);
    return {
      provider: this.id,
      model,
      rawOutputPath: outputPath,
      traceId: response.headers.get("x-siliconcloud-trace-id"),
      requestParameters: publicParameters,
      retryCount,
    };
  }

  private assertConfigured(): void {
    if (!this.isConfigured()) {
      throw new StructuredTtsError(
        "PROVIDER_NOT_CONFIGURED",
        "SiliconFlow is not configured. Set SILICONFLOW_API_KEY in the process environment.",
      );
    }
  }

  private async request(
    init: RequestInit,
  ): Promise<{ response: Response; retryCount: number }> {
    let lastError: unknown;
    let retryCount = 0;
    for (let attempt = 0; attempt <= this.config.maxRetries; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        this.config.timeoutMs,
      );
      try {
        const response = await this.fetcher(
          `${cleanBaseUrl(this.config.baseUrl)}/audio/speech`,
          { ...init, signal: controller.signal },
        );
        if (
          (response.status === 429 || response.status >= 500) &&
          attempt < this.config.maxRetries
        ) {
          retryCount += 1;
          await this.delay(retryDelay(response, attempt));
          continue;
        }
        return { response, retryCount };
      } catch (error) {
        lastError = error;
        if (attempt < this.config.maxRetries) {
          retryCount += 1;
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
    const detail =
      lastError instanceof Error ? lastError.message : String(lastError);
    throw new StructuredTtsError(
      timedOut ? "PROVIDER_TIMEOUT" : "PROVIDER_REQUEST_FAILED",
      timedOut
        ? `SiliconFlow request timed out after ${this.config.timeoutMs}ms.`
        : `SiliconFlow request failed: ${safeMessage(detail, this.config.apiKey)}`,
      true,
      null,
      retryCount,
    );
  }

  private async responseError(
    response: Response,
    retryCount: number,
  ): Promise<StructuredTtsError> {
    const raw = (await response.text()).slice(0, 500);
    const detail = safeMessage(raw, this.config.apiKey).trim();
    const suffix = detail ? `: ${detail}` : "";
    if (response.status === 401) {
      return new StructuredTtsError(
        "PROVIDER_AUTHENTICATION_FAILED",
        `SiliconFlow authentication failed with HTTP 401${suffix}`,
        false,
        401,
        retryCount,
      );
    }
    if (response.status === 403) {
      return new StructuredTtsError(
        "PROVIDER_FORBIDDEN",
        `SiliconFlow access was forbidden with HTTP 403${suffix}`,
        false,
        403,
        retryCount,
      );
    }
    if (response.status === 402) {
      return new StructuredTtsError(
        "PROVIDER_QUOTA_EXHAUSTED",
        `SiliconFlow account balance is insufficient (HTTP 402)${suffix}`,
        false,
        402,
        retryCount,
      );
    }
    if (response.status === 429) {
      return new StructuredTtsError(
        "PROVIDER_RATE_LIMITED",
        `SiliconFlow was rate limited after bounded retries${suffix}`,
        true,
        429,
        retryCount,
      );
    }
    return new StructuredTtsError(
      "PROVIDER_REQUEST_FAILED",
      `SiliconFlow synthesis failed with HTTP ${response.status}${suffix}`,
      response.status >= 500,
      response.status,
      retryCount,
    );
  }
}
