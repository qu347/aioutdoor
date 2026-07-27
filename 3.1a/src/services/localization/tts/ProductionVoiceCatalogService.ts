import SiliconFlowStructuredTtsProvider from "@/services/localization/tts/SiliconFlowStructuredTtsProvider";
import {
  StructuredTtsError,
  type StructuredTtsProvider,
} from "@/services/localization/tts/StructuredTtsProvider";
import type {
  ProductionVoiceCatalogDocument,
  StructuredTtsLocale,
} from "@/services/localization/tts/types";

export default class ProductionVoiceCatalogService {
  constructor(
    private readonly provider: StructuredTtsProvider = new SiliconFlowStructuredTtsProvider(),
  ) {}

  async list(
    targetLanguage: StructuredTtsLocale,
  ): Promise<ProductionVoiceCatalogDocument> {
    try {
      const voices = await this.provider.listVoices(targetLanguage);
      return this.document(targetLanguage, voices, [
        ...(this.provider.isConfigured()
          ? [
              "SILICONFLOW_API_KEY is configured, but catalog presence alone does not prove authentication.",
            ]
          : [
              "SILICONFLOW_API_KEY is not configured; preset catalog entries remain available for casting preparation only.",
            ]),
        "All preset voices require real English preview validation and human casting confirmation.",
      ]);
    } catch (error) {
      const message =
        error instanceof StructuredTtsError
          ? `${error.code}: ${error.message}`
          : error instanceof Error
            ? error.message
            : String(error);
      return this.document(targetLanguage, [], [
        `Production voice catalog could not be loaded: ${message}`,
      ]);
    }
  }

  private document(
    targetLanguage: StructuredTtsLocale,
    voices: Awaited<ReturnType<StructuredTtsProvider["listVoices"]>>,
    warnings: string[],
  ): ProductionVoiceCatalogDocument {
    const maleCandidates = voices.filter(
      (voice) => voice.genderMetadata === "male",
    ).length;
    const femaleCandidates = voices.filter(
      (voice) => voice.genderMetadata === "female",
    ).length;
    const groupFallbackCandidates = voices.length;
    return {
      schemaVersion: "1.0",
      provider: this.provider.id,
      targetLanguage,
      providerAvailable: this.provider.isConfigured(),
      fetchedFromProvider: false,
      providerAuthenticated: false,
      model: this.provider.defaultModel,
      voices,
      requirements: {
        maleCandidates,
        femaleCandidates,
        groupFallbackCandidates,
        satisfied:
          maleCandidates >= 2 &&
          femaleCandidates >= 2 &&
          groupFallbackCandidates >= 1,
      },
      warnings,
    };
  }
}
