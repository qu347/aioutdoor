/**
 * Localization Job type definitions.
 *
 * Defines the unified Job state machine and data structures
 * used by both ToonFlow (Node.js) and Python API (FastAPI).
 */

/** Unified job status state machine */
export type JobStatus =
  | "queued"
  | "preparing"
  | "transcribing"
  | "segmenting"
  | "translating"
  | "tts"
  | "rendering"
  | "completed"
  | "failed"
  | "cancelled";

/** Pipeline stage names */
export type PipelineStage =
  | ""
  | "preparing"
  | "transcribing"
  | "segmenting"
  | "translating"
  | "tts"
  | "rendering"
  | "done";

/** Request to create a new localization job (ToonFlow鈫扨ython) */
export interface CreatePythonJobRequest {
  jobId: string;
  inputVideo: string; // Absolute path
  sourceLanguage: string;
  targetLanguage: string;
  enableSubtitle: boolean;
  enableDubbing: boolean;
  config: Record<string, unknown>;
}

/** Response from Python API for job status */
export interface PythonJobResponse {
  jobId: string;
  status: JobStatus;
  stage: string;
  progress: number;
  outputVideo: string | null;
  subtitleFile: string | null;
  audioFile: string | null;
  error: string | null;
}

/** Request from ToonFlow frontend to create a localization job */
export interface CreateLocalizationJobRequest {
  projectId: number;
  inputVideo: string; // Relative path in oss (e.g., "oss/123/video/xxx.mp4")
  sourceLanguage: string;
  targetLanguage: string;
  enableSubtitle: boolean;
  enableDubbing: boolean;
  /** Optional config overrides (api key, model, etc.) */
  config?: Record<string, unknown>;
}

/** Full localization job record (stored in o_localization_job table) */
export interface LocalizationJob {
  jobId: string;
  projectId: number;
  videoId: number | null;
  status: JobStatus;
  stage: string;
  progress: number;
  sourceLanguage: string;
  targetLanguage: string;
  enableSubtitle: number; // SQLite doesn't have boolean
  enableDubbing: number;
  inputVideo: string;
  outputVideo: string | null;
  subtitleFile: string | null;
  audioFile: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: number;
  updatedAt: number;
}

/** Response sent to ToonFlow frontend */
export interface LocalizationJobResponse {
  jobId: string;
  projectId: number;
  videoId: number | null;
  status: JobStatus;
  stage: string;
  progress: number;
  sourceLanguage: string;
  targetLanguage: string;
  enableSubtitle: boolean;
  enableDubbing: boolean;
  inputVideo: string;
  outputVideo: string | null;
  subtitleFile: string | null;
  audioFile: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: number;
  updatedAt: number;
}

/** Terminal job states (no further transitions) */
export const TERMINAL_STATUSES: JobStatus[] = [
  "completed",
  "failed",
  "cancelled",
];

/** Active job states (may transition to another state) */
export const ACTIVE_STATUSES: JobStatus[] = [
  "queued",
  "preparing",
  "transcribing",
  "segmenting",
  "translating",
  "tts",
  "rendering",
];
