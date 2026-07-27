import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import {
  access,
  copyFile,
  mkdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import type { CharacterVoiceMapping } from "@/services/localization/voice/types";
import AudioContractService from "@/services/localization/tts/AudioContractService";
import AudioNormalizationService, {
  type AudioInspector,
} from "@/services/localization/tts/AudioNormalizationService";
import SiliconFlowStructuredTtsProvider from "@/services/localization/tts/SiliconFlowStructuredTtsProvider";
import {
  StructuredTtsError,
  type StructuredTtsProvider,
} from "@/services/localization/tts/StructuredTtsProvider";
import type {
  ProviderSynthesisArtifact,
  StructuredTtsRequest,
  StructuredTtsResult,
} from "@/services/localization/tts/types";

interface AudioNormalizer {
  normalize(
    inputPath: string,
    outputPath: string,
  ): ReturnType<AudioNormalizationService["normalize"]>;
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export default class StructuredTtsService {
  constructor(
    private readonly provider: StructuredTtsProvider = new SiliconFlowStructuredTtsProvider(),
    private readonly audioContract: AudioInspector = new AudioContractService(),
    private readonly normalizer: AudioNormalizer = new AudioNormalizationService(
      audioContract,
    ),
    private readonly cacheDirectory =
      process.env.TOONFLOW_TTS_CACHE_DIR?.trim() ||
      path.join(os.tmpdir(), "toonflow-structured-tts-cache"),
  ) {}

  static cacheKey(
    provider: string,
    request: StructuredTtsRequest,
  ): string {
    const canonical = JSON.stringify({
      provider,
      model: request.model ?? null,
      text: request.text,
      voiceId: request.voiceId,
      locale: request.targetLanguage,
      style: request.style,
      speed: request.speakingRate ?? 1,
      gain: request.gain ?? 0,
      pitch: request.pitch,
      format: request.responseFormat ?? "wav",
      sampleRate: request.sampleRate ?? 44100,
      stream: request.stream ?? false,
    });
    return crypto.createHash("sha256").update(canonical).digest("hex");
  }

  async synthesizePreview(
    request: StructuredTtsRequest,
    outputPath: string,
    rawOutputPath = outputPath.replace(/\.wav$/iu, ".raw.wav"),
  ): Promise<StructuredTtsResult> {
    const resolvedRequest = {
      ...request,
      model: request.model ?? this.provider.defaultModel,
    };
    const cacheKey = StructuredTtsService.cacheKey(
      this.provider.id,
      resolvedRequest,
    );
    const rawCachePath = path.join(
      this.cacheDirectory,
      `${cacheKey}.raw.wav`,
    );
    const normalizedCachePath = path.join(
      this.cacheDirectory,
      `${cacheKey}.wav`,
    );
    const metadataCachePath = path.join(
      this.cacheDirectory,
      `${cacheKey}.json`,
    );
    await mkdir(this.cacheDirectory, { recursive: true });
    await Promise.all([
      mkdir(path.dirname(outputPath), { recursive: true }),
      mkdir(path.dirname(rawOutputPath), { recursive: true }),
    ]);

    let cacheHit = false;
    let artifact: ProviderSynthesisArtifact | null = null;
    if (
      (await exists(rawCachePath)) &&
      (await exists(normalizedCachePath)) &&
      (await exists(metadataCachePath))
    ) {
      try {
        await Promise.all([
          this.audioContract.inspect(rawCachePath),
          this.audioContract.probe(normalizedCachePath),
        ]);
        artifact = JSON.parse(
          await readFile(metadataCachePath, "utf8"),
        ) as ProviderSynthesisArtifact;
        cacheHit = true;
      } catch {
        await Promise.all([
          rm(rawCachePath, { force: true }),
          rm(normalizedCachePath, { force: true }),
          rm(metadataCachePath, { force: true }),
        ]);
      }
    }
    if (!cacheHit) {
      try {
        artifact = await this.provider.synthesize(
          resolvedRequest,
          rawCachePath,
        );
        await this.normalizer.normalize(rawCachePath, normalizedCachePath);
        await writeFile(
          metadataCachePath,
          `${JSON.stringify(artifact, null, 2)}\n`,
          "utf8",
        );
      } catch (error) {
        await Promise.all([
          rm(rawCachePath, { force: true }),
          rm(normalizedCachePath, { force: true }),
          rm(metadataCachePath, { force: true }),
        ]);
        throw error;
      }
    }
    if (!artifact) {
      throw new StructuredTtsError(
        "PROVIDER_REQUEST_FAILED",
        "Structured TTS cache metadata was unavailable.",
      );
    }
    if (path.resolve(rawCachePath) !== path.resolve(rawOutputPath)) {
      await copyFile(rawCachePath, rawOutputPath);
    }
    if (path.resolve(normalizedCachePath) !== path.resolve(outputPath)) {
      await copyFile(normalizedCachePath, outputPath);
    }
    const [rawAudio, normalizedAudio] = await Promise.all([
      this.audioContract.inspect(rawOutputPath),
      this.audioContract.probe(outputPath),
    ]);
    return {
      dialogueId: request.dialogueId,
      provider: this.provider.id,
      voiceId: request.voiceId,
      outputPath,
      rawOutputPath,
      audioDuration: normalizedAudio.duration,
      sampleRate: normalizedAudio.sampleRate,
      channels: normalizedAudio.channels,
      codec: normalizedAudio.codec,
      warnings: cacheHit ? ["CACHE_HIT"] : [],
      model: artifact.model,
      rawAudio,
      normalizedAudio,
      providerTraceId: artifact.traceId,
      requestParameters: artifact.requestParameters,
      cacheHit,
      retryCount: artifact.retryCount ?? 0,
    };
  }

  async synthesizeWithMapping(
    request: StructuredTtsRequest,
    mapping: CharacterVoiceMapping,
    outputPath: string,
    rawOutputPath?: string,
  ): Promise<StructuredTtsResult> {
    if (!mapping.enabled) {
      throw new StructuredTtsError(
        "MAPPING_DISABLED",
        `Character mapping ${mapping.characterId} is disabled.`,
      );
    }
    if (mapping.source !== "manual") {
      throw new StructuredTtsError(
        "MAPPING_NOT_MANUAL",
        `Character mapping ${mapping.characterId} is suggested and cannot be used for production synthesis.`,
      );
    }
    if (
      mapping.provider !== this.provider.id ||
      mapping.voiceId !== request.voiceId ||
      mapping.targetLanguage !== request.targetLanguage
    ) {
      throw new StructuredTtsError(
        "INVALID_PARAMETER",
        "Structured TTS request does not match the confirmed character mapping.",
      );
    }
    return this.synthesizePreview(request, outputPath, rawOutputPath);
  }
}
