import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import type {
  TranslatedDialogue,
  TranslatedDialogueDocument,
} from "@/services/localization/dialogue/types";
import CharacterVoiceMappingService from "@/services/localization/voice/CharacterVoiceMappingService";
import VoiceCatalogService from "@/services/localization/voice/VoiceCatalogService";
import VoicePreviewService from "@/services/localization/voice/VoicePreviewService";
import type {
  VoicePreviewManifest,
  VoicePreviewResult,
} from "@/services/localization/voice/types";

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function safeFilePart(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 80);
}

function previewLine(
  dialogues: TranslatedDialogue[],
): TranslatedDialogue {
  return [...dialogues].sort((left, right) => {
    const leftWords = left.translatedText.trim().split(/\s+/u).length;
    const rightWords = right.translatedText.trim().split(/\s+/u).length;
    return (
      Math.abs(leftWords - 12) - Math.abs(rightWords - 12) ||
      left.sequence - right.sequence
    );
  })[0];
}

async function main() {
  const projectRoot = path.resolve(argument("project-root") ?? "..");
  const dialogueFile = path.resolve(
    argument("dialogue") ?? path.join(projectRoot, "dialogue.en.json"),
  );
  const previewDirectory = path.resolve(
    argument("preview-dir") ?? path.join(projectRoot, "voice_previews"),
  );
  const mappingFile = path.resolve(
    argument("mapping") ??
      path.join(projectRoot, "character-voice-map.en-US.json"),
  );
  const catalogFile = path.join(
    previewDirectory,
    "voice-catalog.en-US.json",
  );
  const previewManifestFile = path.join(
    previewDirectory,
    "voice-preview-manifest.json",
  );
  const dialogues = JSON.parse(
    await readFile(dialogueFile, "utf8"),
  ) as TranslatedDialogueDocument;
  if (
    dialogues.projectId !== 1784962505637 ||
    dialogues.episodeId !== 2 ||
    dialogues.targetLanguage !== "en-US"
  ) {
    throw new Error(
      "Dialogue input does not match the audited project/episode/en-US scope.",
    );
  }

  const catalog = await new VoiceCatalogService().list("en-US");
  const availableVoices = catalog.voices.filter(
    (voice) => voice.availability === "available",
  );
  const suggestedVoice = availableVoices[0] ?? null;
  const characterDialogues = new Map<number, TranslatedDialogue[]>();
  for (const dialogue of dialogues.dialogues) {
    if (
      dialogue.speakerType !== "character" ||
      dialogue.characterId === null
    ) {
      continue;
    }
    const items = characterDialogues.get(dialogue.characterId) ?? [];
    items.push(dialogue);
    characterDialogues.set(dialogue.characterId, items);
  }

  const mapping = new CharacterVoiceMappingService().build({
    dialogues,
    provider: suggestedVoice?.provider ?? "windows-sapi",
    targetLanguage: "en-US",
    mappings: [...characterDialogues]
      .sort((left, right) => left[0] - right[0])
      .map(([characterId, items]) => ({
        characterId,
        characterName:
          items[0].characterName ?? items[0].speakerName,
        voiceId: suggestedVoice?.voiceId ?? "",
        enabled: false,
        style: null,
        speakingRate: null,
        pitch: null,
        source: "suggested" as const,
      })),
    fallbacks: {
      narratorVoiceId: null,
      groupVoiceId: suggestedVoice?.voiceId ?? null,
      unknownVoiceId: null,
    },
    catalog: catalog.voices,
  });
  if (suggestedVoice && dialogues.dialogues.some((d) => d.speakerType === "group")) {
    mapping.warnings.push({
      code: "SUGGESTION_REQUIRES_CONFIRMATION",
      message:
        "The suggested group fallback requires manual confirmation before production use.",
      speakerType: "group",
      details: { voiceId: suggestedVoice.voiceId },
    });
  }

  await mkdir(previewDirectory, { recursive: true });
  await writeFile(
    catalogFile,
    `${JSON.stringify(catalog, null, 2)}\n`,
    "utf8",
  );
  await writeFile(
    mappingFile,
    `${JSON.stringify(mapping, null, 2)}\n`,
    "utf8",
  );

  const previewService = new VoicePreviewService();
  const previews: VoicePreviewResult[] = [];
  for (const [characterId, items] of [...characterDialogues].sort(
    (left, right) => left[0] - right[0],
  )) {
    const line = previewLine(items);
    for (const voice of availableVoices) {
      const outputFile = path.join(
        previewDirectory,
        `character-${characterId}-${safeFilePart(voice.voiceId)}.wav`,
      );
      previews.push(
        await previewService.create({
          projectId: dialogues.projectId,
          episodeId: dialogues.episodeId,
          characterId,
          characterName:
            line.characterName ?? line.speakerName,
          dialogueId: line.dialogueId,
          text: line.translatedText,
          provider: voice.provider,
          voiceId: voice.voiceId,
          targetLanguage: "en-US",
          outputFile,
          style: null,
          speakingRate: null,
          pitch: null,
        }),
      );
    }
  }
  const manifest: VoicePreviewManifest = {
    schemaVersion: "1.0",
    projectId: dialogues.projectId,
    episodeId: dialogues.episodeId,
    targetLanguage: "en-US",
    generatedAt: new Date().toISOString(),
    catalogFile,
    mappingFile,
    previews,
    warnings: [
      ...catalog.warnings,
      ...(availableVoices.length < 2
        ? [
            "Fewer than two en-US preview voices are available, so the current catalog is insufficient for meaningful casting.",
          ]
        : []),
    ],
  };
  await writeFile(
    previewManifestFile,
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8",
  );
  console.log(
    JSON.stringify(
      {
        catalogFile,
        mappingFile,
        previewManifestFile,
        availableVoices: availableVoices.length,
        previewsCompleted: previews.filter(
          (preview) => preview.status === "completed",
        ).length,
        previewsFailed: previews.filter(
          (preview) => preview.status === "failed",
        ).length,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
