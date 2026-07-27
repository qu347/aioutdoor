import type {
  TranslatedDialogueDocument,
  UnifiedDialogueDocument,
} from "@/services/localization/dialogue/types";

interface TranslationItem {
  dialogueId: string;
  translatedText: string;
}

type TranslationInvoker = (input: {
  model: string;
  system: string;
  prompt: string;
}) => Promise<string>;

const DEFAULT_TRANSLATION_MODEL =
  process.env.LOCALIZATION_TRANSLATION_MODEL ??
  "deepseek:deepseek-v4-flash";

function parseTranslationItems(rawText: string): TranslationItem[] {
  const start = rawText.indexOf("[");
  const end = rawText.lastIndexOf("]");
  if (start < 0 || end < start) {
    throw new Error("Translation model did not return a JSON array.");
  }

  const parsed: unknown = JSON.parse(rawText.slice(start, end + 1));
  if (!Array.isArray(parsed)) {
    throw new Error("Translation model response is not an array.");
  }

  return parsed.map((item, index) => {
    if (
      typeof item !== "object" ||
      item === null ||
      typeof (item as Record<string, unknown>).dialogueId !== "string" ||
      typeof (item as Record<string, unknown>).translatedText !== "string"
    ) {
      throw new Error(`Invalid translation item at index ${index}.`);
    }
    return {
      dialogueId: (item as Record<string, string>).dialogueId,
      translatedText: (item as Record<string, string>).translatedText.trim(),
    };
  });
}

export class StructuredDialogueTranslationService {
  constructor(
    private readonly model = DEFAULT_TRANSLATION_MODEL,
    private readonly invoke: TranslationInvoker = async ({
      model,
      system,
      prompt,
    }) => {
      const { default: u } = await import("@/utils");
      const result = await u.Ai.Text(model as `${string}:${string}`).invoke({
        system,
        prompt,
      });
      return result.text;
    },
  ) {}

  async translate(
    source: UnifiedDialogueDocument,
    targetLanguage = "en-US",
  ): Promise<TranslatedDialogueDocument> {
    const payload = source.dialogues.map((dialogue) => ({
      dialogueId: dialogue.dialogueId,
      speakerName: dialogue.speakerName,
      emotion: dialogue.emotion,
      sourceText: dialogue.sourceText,
    }));
    const system = [
      "You are a professional short-drama localization translator.",
      `Translate only sourceText into ${targetLanguage}.`,
      "Preserve names, relationships, dramatic intent, and concise spoken rhythm.",
      "Do not translate dialogueId and do not add or remove records.",
      "Return only a JSON array of objects with dialogueId and translatedText.",
    ].join(" ");
    const prompt = JSON.stringify(payload);
    const rawText = await this.invoke({
      model: this.model,
      system,
      prompt,
    });
    const translatedItems = parseTranslationItems(rawText);
    const translations = new Map<string, string>();

    for (const item of translatedItems) {
      if (translations.has(item.dialogueId)) {
        throw new Error(`Duplicate translated dialogueId: ${item.dialogueId}`);
      }
      translations.set(item.dialogueId, item.translatedText);
    }

    const expectedIds = new Set(
      source.dialogues.map((dialogue) => dialogue.dialogueId),
    );
    const unexpectedIds = [...translations.keys()].filter(
      (dialogueId) => !expectedIds.has(dialogueId),
    );
    const missingIds = [...expectedIds].filter(
      (dialogueId) => !translations.has(dialogueId),
    );
    if (unexpectedIds.length || missingIds.length) {
      throw new Error(
        `Translation coverage mismatch. missing=${missingIds.join(",") || "none"} ` +
          `unexpected=${unexpectedIds.join(",") || "none"}`,
      );
    }

    return {
      ...source,
      translationProvider: "toonflow-text-model",
      translationModel: this.model,
      targetLanguage,
      translatedAt: new Date().toISOString(),
      dialogues: source.dialogues.map((dialogue) => ({
        ...dialogue,
        targetLanguage,
        translatedText: translations.get(dialogue.dialogueId)!,
      })),
    };
  }
}

export { parseTranslationItems };
export default StructuredDialogueTranslationService;
