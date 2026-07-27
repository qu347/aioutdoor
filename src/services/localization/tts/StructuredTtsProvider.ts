import type {
  ProviderSynthesisArtifact,
  ProductionVoiceCatalogEntry,
  StructuredTtsLocale,
  StructuredTtsProviderId,
  StructuredTtsRequest,
} from "@/services/localization/tts/types";

export type StructuredTtsErrorCode =
  | "PROVIDER_NOT_CONFIGURED"
  | "PROVIDER_AUTHENTICATION_FAILED"
  | "PROVIDER_FORBIDDEN"
  | "PROVIDER_QUOTA_EXHAUSTED"
  | "PROVIDER_TIMEOUT"
  | "PROVIDER_RATE_LIMITED"
  | "PROVIDER_REQUEST_FAILED"
  | "VOICE_NOT_FOUND"
  | "VOICE_LOCALE_MISMATCH"
  | "STYLE_UNSUPPORTED"
  | "INVALID_PARAMETER"
  | "OUTPUT_CONTRACT_FAILED"
  | "MAPPING_DISABLED"
  | "MAPPING_NOT_MANUAL";

export class StructuredTtsError extends Error {
  constructor(
    public readonly code: StructuredTtsErrorCode,
    message: string,
    public readonly retryable: boolean = false,
    public readonly statusCode: number | null = null,
    public readonly retryCount: number = 0,
  ) {
    super(message);
    this.name = "StructuredTtsError";
  }
}

export interface StructuredTtsProvider {
  readonly id: StructuredTtsProviderId;
  readonly defaultModel: string;
  isConfigured(): boolean;
  listVoices(
    locale: StructuredTtsLocale,
  ): Promise<ProductionVoiceCatalogEntry[]>;
  synthesize(
    request: StructuredTtsRequest,
    outputPath: string,
  ): Promise<ProviderSynthesisArtifact>;
}
