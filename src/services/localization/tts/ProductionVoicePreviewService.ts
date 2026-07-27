import SiliconFlowStructuredTtsProvider from "@/services/localization/tts/SiliconFlowStructuredTtsProvider";
import { StructuredTtsError } from "@/services/localization/tts/StructuredTtsProvider";
import StructuredTtsService from "@/services/localization/tts/StructuredTtsService";
import type {
  ProductionVoicePreviewRequest,
  ProductionVoicePreviewResult,
} from "@/services/localization/tts/types";

export default class ProductionVoicePreviewService {
  constructor(
    private readonly service: StructuredTtsService = new StructuredTtsService(
      new SiliconFlowStructuredTtsProvider(),
    ),
  ) {}

  async create(
    request: ProductionVoicePreviewRequest,
    originalText: string | null = null,
  ): Promise<ProductionVoicePreviewResult> {
    try {
      const result = await this.service.synthesizePreview(
        request,
        request.outputPath,
        request.rawOutputPath,
      );
      return {
        status: "completed",
        projectId: request.projectId,
        episodeId: request.episodeId,
        castingKey: request.castingKey,
        characterId: request.characterId,
        characterName: request.characterName,
        dialogueId: request.dialogueId,
        originalText,
        text: request.text.trim(),
        provider: "siliconflow",
        voiceId: request.voiceId,
        targetLanguage: request.targetLanguage,
        outputPath: result.outputPath,
        rawOutputPath: result.rawOutputPath,
        parameters: {
          model: result.model,
          style: request.style,
          speed: request.speakingRate ?? 1,
          gain: request.gain ?? 0,
          responseFormat: request.responseFormat ?? "wav",
          requestedSampleRate: request.sampleRate ?? 44100,
          pitch: request.pitch,
        },
        rawFfprobe: result.rawAudio,
        normalizedFfprobe: result.normalizedAudio,
        providerTraceId: result.providerTraceId,
        requestParameters: result.requestParameters,
        englishEvaluation: {
          status: "not-reviewed",
          pronunciation: "pending human listening review",
          personNames: "pending human listening review",
          numbersAndPunctuation: "pending human listening review",
          longSentence: "pending human listening review",
          emotionPrompt: "pending human listening review",
          truncated: null,
          notes: [
            "Technical synthesis succeeded; English quality is not approved until a human listens to this preview.",
          ],
        },
        errorCode: null,
        errorMessage: null,
        warnings: [
          ...result.warnings,
          ...(result.audioDuration < 3 || result.audioDuration > 8
            ? [
                `Measured preview duration ${result.audioDuration.toFixed(3)}s is outside the requested 3-8 second review window.`,
              ]
            : []),
        ],
        whisperxUsed: false,
        asrUsed: false,
        demucsUsed: false,
      };
    } catch (error) {
      return this.failure(request, originalText, error);
    }
  }

  private failure(
    request: ProductionVoicePreviewRequest,
    originalText: string | null,
    error: unknown,
  ): ProductionVoicePreviewResult {
    return {
      status: "failed",
      projectId: request.projectId,
      episodeId: request.episodeId,
      castingKey: request.castingKey,
      characterId: request.characterId,
      characterName: request.characterName,
      dialogueId: request.dialogueId,
      originalText,
      text: request.text,
      provider: "siliconflow",
      voiceId: request.voiceId,
      targetLanguage: request.targetLanguage,
      outputPath: request.outputPath,
      rawOutputPath: request.rawOutputPath,
      parameters: {
        model: request.model ?? "FunAudioLLM/CosyVoice2-0.5B",
        style: request.style,
        speed: request.speakingRate ?? 1,
        gain: request.gain ?? 0,
        responseFormat: request.responseFormat ?? "wav",
        requestedSampleRate: request.sampleRate ?? 44100,
        pitch: request.pitch,
      },
      rawFfprobe: null,
      normalizedFfprobe: null,
      providerTraceId: null,
      requestParameters: null,
      englishEvaluation: {
        status: "not-reviewed",
        pronunciation: "not generated",
        personNames: "not generated",
        numbersAndPunctuation: "not generated",
        longSentence: "not generated",
        emotionPrompt: "not generated",
        truncated: null,
        notes: ["No audio was available for human review."],
      },
      errorCode:
        error instanceof StructuredTtsError
          ? error.code
          : "PROVIDER_REQUEST_FAILED",
      errorMessage:
        error instanceof Error ? error.message : String(error),
      warnings: [],
      whisperxUsed: false,
      asrUsed: false,
      demucsUsed: false,
    };
  }
}
