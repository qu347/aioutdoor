import ScriptDialogueParser, {
  type ParsedScriptDialogue,
} from "@/services/localization/dialogue/parsers/ScriptDialogueParser";
import StoryboardDialogueParser from "@/services/localization/dialogue/parsers/StoryboardDialogueParser";
import ToonFlowDialogueRepository, {
  type DialogueSourceRepository,
  type ToonFlowAssetSource,
  type ToonFlowDialogueSource,
  type ToonFlowStoryboardSource,
} from "@/services/localization/dialogue/repositories/ToonFlowDialogueRepository";
import type {
  DialogueWarning,
  SceneAssetReference,
  SpeakerType,
  UnifiedDialogue,
  UnifiedDialogueDocument,
  UnifiedShotReference,
} from "@/services/localization/dialogue/types";

interface ResolvedSpeaker {
  speakerType: SpeakerType;
  characterId: number | null;
  characterAssetId: number | null;
  characterName: string | null;
  warning?: DialogueWarning;
}

interface AssetCandidate {
  actual: ToonFlowAssetSource;
  root: ToonFlowAssetSource;
  names: Set<string>;
}

function normalizeSpeakerName(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[\s·•._\-—–]+/gu, "")
    .toLocaleLowerCase();
}

function normalizeDialogueText(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[\p{P}\p{S}\s]/gu, "");
}

function parseShotDuration(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function classifyUnresolvedSpeaker(speakerName: string): SpeakerType {
  if (/(?:旁白|画外音|解说|narrator|voice\s*over)/iu.test(speakerName)) {
    return "narrator";
  }
  if (/(?:^众|全体|众人|人群|群体|齐声)/u.test(speakerName)) {
    return "group";
  }
  return "unknown";
}

function uniqueById<T extends { id: number }>(values: T[]): T[] {
  return [...new Map(values.map((value) => [value.id, value])).values()];
}

export class StructuredScriptAdapter {
  constructor(
    private readonly repository: DialogueSourceRepository = new ToonFlowDialogueRepository(),
    private readonly storyboardParser: StoryboardDialogueParser = new StoryboardDialogueParser(),
    private readonly scriptParser: ScriptDialogueParser = new ScriptDialogueParser(),
  ) {}

  async extract(
    projectId: number,
    episodeId: number,
    sourceLanguage = "zh-CN",
  ): Promise<UnifiedDialogueDocument> {
    const source = await this.repository.loadEpisode(projectId, episodeId);
    return this.buildDocument(source, sourceLanguage);
  }

  buildDocument(
    source: ToonFlowDialogueSource,
    sourceLanguage = "zh-CN",
  ): UnifiedDialogueDocument {
    const warnings: DialogueWarning[] = [];
    const dialogues: UnifiedDialogue[] = [];
    const assetsById = new Map(source.assets.map((asset) => [asset.id, asset]));
    const storyboardAssetIds = new Map<number, number[]>();

    for (const link of source.storyboardAssetLinks) {
      if (typeof link.storyboardId !== "number") continue;
      const ids = storyboardAssetIds.get(link.storyboardId) ?? [];
      ids.push(link.assetId);
      storyboardAssetIds.set(link.storyboardId, ids);
    }

    const episodeAssetIds = new Set(source.scriptAssetLinks.map((link) => link.assetId));
    const episodeRoles = source.assets.filter(
      (asset) => asset.type === "role" && episodeAssetIds.has(asset.id),
    );
    const projectRoles = source.assets.filter((asset) => asset.type === "role");
    const shots = source.storyboards.map((shot, position) =>
      this.toShotReference(
        shot,
        position,
        storyboardAssetIds.get(shot.id) ?? [],
        assetsById,
      ),
    );

    let dialogueCandidateCount = 0;
    let sequence = 1;

    source.storyboards.forEach((shot, position) => {
      const shotIndex = shot.index ?? position;
      const linkedAssets = (storyboardAssetIds.get(shot.id) ?? [])
        .map((assetId) => assetsById.get(assetId))
        .filter((asset): asset is ToonFlowAssetSource => Boolean(asset));
      const shotRoles = linkedAssets.filter((asset) => asset.type === "role");
      const sceneAssets = this.toSceneAssets(linkedAssets);
      const parsed = this.storyboardParser.parse(shot.videoDesc);

      dialogueCandidateCount += parsed.dialogueCandidateCount;
      warnings.push(
        ...parsed.warnings.map((warning) => ({
          ...warning,
          shotId: shot.id,
          shotIndex,
        })),
      );

      parsed.dialogues.forEach((parsedDialogue, lineIndex) => {
        const dialogueId = `tf:${source.project.id}:${source.script.id}:${shot.id}:${lineIndex + 1}`;
        const resolved = this.resolveSpeaker(
          parsedDialogue.speakerName,
          shotRoles,
          episodeRoles,
          projectRoles,
          assetsById,
        );

        if (resolved.warning) {
          warnings.push({
            ...resolved.warning,
            shotId: shot.id,
            shotIndex,
            dialogueId,
          });
        }

        dialogues.push({
          dialogueId,
          sequence: sequence++,
          projectId: source.project.id,
          episodeId: source.script.id,
          shotId: shot.id,
          shotIndex,
          trackId: shot.trackId,
          lineIndexInShot: lineIndex + 1,
          speakerName: parsedDialogue.speakerName,
          speakerType: resolved.speakerType,
          characterId: resolved.characterId,
          characterAssetId: resolved.characterAssetId,
          characterName: resolved.characterName,
          dialogueType: parsedDialogue.dialogueType,
          sourceText: parsedDialogue.sourceText,
          emotion: parsedDialogue.emotion,
          sceneAssets,
          shotDuration: parseShotDuration(shot.duration),
          startTime: null,
          endTime: null,
          duration: null,
          timingSource: "missing",
          sourceReferences: [
            {
              table: "o_storyboard",
              recordId: shot.id,
              field: "videoDesc",
            },
            {
              table: "o_script",
              recordId: source.script.id,
              field: "content",
            },
          ],
        });
      });
    });

    const scriptDialogues = this.scriptParser.parse(source.script.content);
    if (source.script.content.trim() && scriptDialogues.length === 0) {
      warnings.push({
        code: "SCRIPT_DIALOGUE_PARSE_FAILED",
        message: "剧本内容存在，但没有解析到任何 baseline 台词。",
      });
    }

    const coverageWarnings = this.compareCoverage(scriptDialogues, dialogues);
    warnings.push(...coverageWarnings);

    const resolvedSpeakerCount = dialogues.filter(
      (dialogue) => dialogue.characterId !== null,
    ).length;
    const unresolvedSpeakerCount = dialogues.length - resolvedSpeakerCount;
    const scriptOnlyDialogueCount = coverageWarnings.filter(
      (warning) => warning.code === "SCRIPT_ONLY_DIALOGUE",
    ).length;
    const storyboardOnlyDialogueCount = coverageWarnings.filter(
      (warning) => warning.code === "STORYBOARD_ONLY_DIALOGUE",
    ).length;

    return {
      schemaVersion: "1.0",
      provider: "toonflow-structured-script",
      projectId: source.project.id,
      projectName: source.project.name,
      episodeId: source.script.id,
      episodeName: source.script.name,
      sourceLanguage,
      timingMode: "none",
      createdAt: new Date().toISOString(),
      shots,
      dialogues,
      coverage: {
        totalShots: source.storyboards.length,
        dialogueCount: dialogueCandidateCount,
        parsedDialogueCount: dialogues.length,
        resolvedSpeakerCount,
        unresolvedSpeakerCount,
        speakerResolutionRate:
          dialogues.length === 0
            ? 1
            : Number((resolvedSpeakerCount / dialogues.length).toFixed(4)),
        scriptDialogueCount: scriptDialogues.length,
        scriptOnlyDialogueCount,
        storyboardOnlyDialogueCount,
        warningCount: warnings.length,
      },
      warnings,
    };
  }

  private toShotReference(
    shot: ToonFlowStoryboardSource,
    position: number,
    assetIds: number[],
    assetsById: Map<number, ToonFlowAssetSource>,
  ): UnifiedShotReference {
    const linkedAssets = assetIds
      .map((assetId) => assetsById.get(assetId))
      .filter((asset): asset is ToonFlowAssetSource => Boolean(asset));

    return {
      shotId: shot.id,
      shotIndex: shot.index ?? position,
      trackId: shot.trackId,
      shotDuration: parseShotDuration(shot.duration),
      sceneAssets: this.toSceneAssets(linkedAssets),
    };
  }

  private toSceneAssets(assets: ToonFlowAssetSource[]): SceneAssetReference[] {
    return uniqueById(assets.filter((asset) => asset.type === "scene")).map(
      (asset) => ({
        assetId: asset.id,
        name: asset.name,
        describe: asset.describe,
      }),
    );
  }

  private toAssetCandidates(
    assets: ToonFlowAssetSource[],
    assetsById: Map<number, ToonFlowAssetSource>,
  ): AssetCandidate[] {
    return uniqueById(assets).map((actual) => {
      const root =
        (actual.assetsId !== null ? assetsById.get(actual.assetsId) : undefined) ??
        actual;
      return {
        actual,
        root,
        names: new Set(
          [actual.name, root.name].map(normalizeSpeakerName).filter(Boolean),
        ),
      };
    });
  }

  private resolveSpeaker(
    speakerName: string,
    shotRoles: ToonFlowAssetSource[],
    episodeRoles: ToonFlowAssetSource[],
    projectRoles: ToonFlowAssetSource[],
    assetsById: Map<number, ToonFlowAssetSource>,
  ): ResolvedSpeaker {
    const normalizedSpeaker = normalizeSpeakerName(speakerName);
    const pools = [
      this.toAssetCandidates(shotRoles, assetsById),
      this.toAssetCandidates(episodeRoles, assetsById),
      this.toAssetCandidates(projectRoles, assetsById),
    ];

    for (const pool of pools) {
      const matches = pool.filter((candidate) =>
        candidate.names.has(normalizedSpeaker),
      );
      if (matches.length === 0) continue;

      const rootIds = new Set(matches.map((match) => match.root.id));
      if (rootIds.size > 1) {
        return {
          speakerType: "unknown",
          characterId: null,
          characterAssetId: null,
          characterName: null,
          warning: {
            code: "SPEAKER_AMBIGUOUS",
            message: `说话人“${speakerName}”匹配到多个角色，未自动猜测。`,
            details: {
              candidateCharacterIds: [...rootIds],
            },
          },
        };
      }

      const selected =
        matches.find(
          (candidate) =>
            normalizeSpeakerName(candidate.actual.name) === normalizedSpeaker,
        ) ?? matches[0];
      return {
        speakerType: "character",
        characterId: selected.root.id,
        characterAssetId: selected.actual.id,
        characterName: selected.root.name,
      };
    }

    const speakerType = classifyUnresolvedSpeaker(speakerName);
    return {
      speakerType,
      characterId: null,
      characterAssetId: null,
      characterName: null,
      warning: {
        code: "SPEAKER_UNRESOLVED",
        message: `说话人“${speakerName}”未映射到角色资产。`,
        details: { speakerType },
      },
    };
  }

  private compareCoverage(
    scriptDialogues: ParsedScriptDialogue[],
    storyboardDialogues: UnifiedDialogue[],
  ): DialogueWarning[] {
    const warnings: DialogueWarning[] = [];
    const storyBySpeaker = new Map<string, UnifiedDialogue[]>();

    for (const dialogue of storyboardDialogues) {
      const key = normalizeSpeakerName(dialogue.speakerName);
      const values = storyBySpeaker.get(key) ?? [];
      values.push(dialogue);
      storyBySpeaker.set(key, values);
    }

    for (const scriptDialogue of scriptDialogues) {
      const key = normalizeSpeakerName(scriptDialogue.speakerName);
      const scriptText = normalizeDialogueText(scriptDialogue.sourceText);
      const storyText = (storyBySpeaker.get(key) ?? [])
        .map((dialogue) => normalizeDialogueText(dialogue.sourceText))
        .join("");
      if (scriptText && !storyText.includes(scriptText)) {
        warnings.push({
          code: "SCRIPT_ONLY_DIALOGUE",
          message: `剧本台词未在 Storyboard 中完整找到：${scriptDialogue.speakerName}`,
          rawText: scriptDialogue.sourceText,
          details: { scriptLineNumber: scriptDialogue.lineNumber },
        });
      }
    }

    for (const storyboardDialogue of storyboardDialogues) {
      const key = normalizeSpeakerName(storyboardDialogue.speakerName);
      const storyboardText = normalizeDialogueText(storyboardDialogue.sourceText);
      const matchingScript = scriptDialogues.some(
        (scriptDialogue) =>
          normalizeSpeakerName(scriptDialogue.speakerName) === key &&
          normalizeDialogueText(scriptDialogue.sourceText).includes(
            storyboardText,
          ),
      );
      if (storyboardText && !matchingScript) {
        warnings.push({
          code: "STORYBOARD_ONLY_DIALOGUE",
          message: `Storyboard 台词未在原剧本中找到：${storyboardDialogue.speakerName}`,
          shotId: storyboardDialogue.shotId,
          shotIndex: storyboardDialogue.shotIndex,
          dialogueId: storyboardDialogue.dialogueId,
          rawText: storyboardDialogue.sourceText,
        });
      }
    }

    return warnings;
  }
}

export default StructuredScriptAdapter;
