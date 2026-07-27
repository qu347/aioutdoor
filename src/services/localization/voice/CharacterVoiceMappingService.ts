import type {
  BuildCharacterVoiceMappingInput,
  CharacterVoiceMapping,
  CharacterVoiceMappingDocument,
  ResolvedDialogueVoice,
  VoiceDialogue,
  VoiceMappingWarning,
} from "@/services/localization/voice/types";

function nonEmpty(value: string): string | null {
  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

export default class CharacterVoiceMappingService {
  build(input: BuildCharacterVoiceMappingInput): CharacterVoiceMappingDocument {
    if (input.dialogues.targetLanguage !== input.targetLanguage) {
      throw new Error(
        `Dialogue target language ${input.dialogues.targetLanguage} does not match ${input.targetLanguage}.`,
      );
    }

    const warnings: VoiceMappingWarning[] = [];
    const requiredCharacters = new Map<number, string>();
    const speakerTypes = new Set(
      input.dialogues.dialogues.map((dialogue) => dialogue.speakerType),
    );
    for (const dialogue of input.dialogues.dialogues) {
      if (
        dialogue.speakerType === "character" &&
        dialogue.characterId !== null
      ) {
        requiredCharacters.set(
          dialogue.characterId,
          dialogue.characterName ?? dialogue.speakerName,
        );
      }
    }

    const catalogByVoiceId = new Map(
      (input.catalog ?? [])
        .filter((voice) => voice.provider === input.provider)
        .map((voice) => [voice.voiceId, voice]),
    );
    const suppliedByCharacterId = new Map<
      number,
      (typeof input.mappings)[number]
    >();
    for (const mapping of input.mappings) {
      if (suppliedByCharacterId.has(mapping.characterId)) {
        warnings.push({
          code: "DUPLICATE_CHARACTER_MAPPING",
          message:
            "Multiple mappings were supplied for one root character; only the first was retained.",
          characterId: mapping.characterId,
        });
        continue;
      }
      suppliedByCharacterId.set(mapping.characterId, mapping);
    }

    const mappings: CharacterVoiceMapping[] = [];
    for (const [characterId, characterName] of [...requiredCharacters].sort(
      (left, right) => left[0] - right[0],
    )) {
      const supplied = suppliedByCharacterId.get(characterId);
      if (!supplied) {
        warnings.push({
          code: "MISSING_CHARACTER_MAPPING",
          message: "No voice mapping exists for this root character.",
          characterId,
          details: { characterName },
        });
        continue;
      }
      const voiceId = nonEmpty(supplied.voiceId);
      if (!voiceId) {
        warnings.push({
          code: "MISSING_VOICE_ID",
          message: "The character mapping has an empty voiceId.",
          characterId,
          details: { characterName },
        });
        continue;
      }
      if (input.catalog) {
        const catalogVoice = catalogByVoiceId.get(voiceId);
        if (!catalogVoice) {
          warnings.push({
            code: "VOICE_NOT_IN_CATALOG",
            message:
              "The selected voice does not exist in the active provider catalog.",
            characterId,
            details: { voiceId, provider: input.provider },
          });
          continue;
        }
        if (
          catalogVoice.locale !== input.targetLanguage ||
          catalogVoice.availability !== "available"
        ) {
          warnings.push({
            code: "VOICE_LOCALE_UNSUPPORTED",
            message:
              "The selected voice is unavailable or does not support the target language.",
            characterId,
            details: {
              voiceId,
              voiceLocale: catalogVoice.locale,
              targetLanguage: input.targetLanguage,
              availability: catalogVoice.availability,
            },
          });
          continue;
        }
      }
      mappings.push({
        characterId,
        characterName,
        voiceId,
        provider: input.provider,
        targetLanguage: input.targetLanguage,
        enabled: supplied.enabled ?? false,
        style: supplied.style ?? null,
        speakingRate: supplied.speakingRate ?? null,
        pitch: supplied.pitch ?? null,
        source: supplied.source,
      });
      if (supplied.source === "suggested") {
        warnings.push({
          code: "SUGGESTION_REQUIRES_CONFIRMATION",
          message:
            "Suggested voices are not production mappings until a person confirms and enables them.",
          characterId,
          details: { voiceId },
        });
      }
    }

    if (
      speakerTypes.has("group") &&
      !nonEmpty(input.fallbacks.groupVoiceId ?? "")
    ) {
      warnings.push({
        code: "GROUP_FALLBACK_MISSING",
        message: "Group dialogue exists but groupVoiceId is not configured.",
        speakerType: "group",
      });
    }
    if (
      speakerTypes.has("narrator") &&
      !nonEmpty(input.fallbacks.narratorVoiceId ?? "")
    ) {
      warnings.push({
        code: "NARRATOR_FALLBACK_MISSING",
        message:
          "Narrator dialogue exists but narratorVoiceId is not configured.",
        speakerType: "narrator",
      });
    }
    if (
      speakerTypes.has("unknown") &&
      !nonEmpty(input.fallbacks.unknownVoiceId ?? "")
    ) {
      warnings.push({
        code: "UNKNOWN_FALLBACK_MISSING",
        message:
          "Unknown speakers remain unmapped; no character voice was guessed.",
        speakerType: "unknown",
      });
    }

    return {
      schemaVersion: "1.0",
      projectId: input.dialogues.projectId,
      episodeId: input.dialogues.episodeId,
      targetLanguage: input.targetLanguage,
      provider: input.provider,
      mappings,
      fallbacks: {
        narratorVoiceId:
          nonEmpty(input.fallbacks.narratorVoiceId ?? "") ?? null,
        groupVoiceId:
          nonEmpty(input.fallbacks.groupVoiceId ?? "") ?? null,
        unknownVoiceId:
          nonEmpty(input.fallbacks.unknownVoiceId ?? "") ?? null,
      },
      warnings,
    };
  }

  resolve(
    dialogue: VoiceDialogue,
    document: CharacterVoiceMappingDocument,
  ): ResolvedDialogueVoice {
    if (dialogue.speakerType === "character") {
      const mapping = document.mappings.find(
        (candidate) =>
          candidate.characterId === dialogue.characterId &&
          candidate.enabled,
      );
      if (mapping) {
        return {
          dialogueId: dialogue.dialogueId,
          speakerType: dialogue.speakerType,
          characterId: dialogue.characterId,
          voiceId: mapping.voiceId,
          source: "character",
          warning: null,
        };
      }
      return this.missing(
        dialogue,
        "MISSING_CHARACTER_MAPPING",
        "No enabled root-character voice mapping is available.",
      );
    }

    const fallback =
      dialogue.speakerType === "group"
        ? document.fallbacks.groupVoiceId
        : dialogue.speakerType === "narrator"
          ? document.fallbacks.narratorVoiceId
          : document.fallbacks.unknownVoiceId;
    if (fallback) {
      return {
        dialogueId: dialogue.dialogueId,
        speakerType: dialogue.speakerType,
        characterId: dialogue.characterId,
        voiceId: fallback,
        source:
          dialogue.speakerType === "group"
            ? "group-fallback"
            : dialogue.speakerType === "narrator"
              ? "narrator-fallback"
              : "unknown-fallback",
        warning: null,
      };
    }
    const code =
      dialogue.speakerType === "group"
        ? "GROUP_FALLBACK_MISSING"
        : dialogue.speakerType === "narrator"
          ? "NARRATOR_FALLBACK_MISSING"
          : "UNKNOWN_FALLBACK_MISSING";
    return this.missing(
      dialogue,
      code,
      "No explicit fallback voice is configured; no character voice was guessed.",
    );
  }

  private missing(
    dialogue: VoiceDialogue,
    code: VoiceMappingWarning["code"],
    message: string,
  ): ResolvedDialogueVoice {
    return {
      dialogueId: dialogue.dialogueId,
      speakerType: dialogue.speakerType,
      characterId: dialogue.characterId,
      voiceId: null,
      source: "missing",
      warning: {
        code,
        message,
        characterId: dialogue.characterId ?? undefined,
        dialogueId: dialogue.dialogueId,
        speakerType: dialogue.speakerType,
      },
    };
  }
}
