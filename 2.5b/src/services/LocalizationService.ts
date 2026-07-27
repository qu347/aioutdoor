/**
 * LocalizationService - Bridge between ToonFlow and VideoLingo Python API.
 *
 * Responsibilities:
 * - Create localization jobs in the database
 * - Communicate with the Python FastAPI service via HTTP
 * - Poll and update job status
 * - Map between ToonFlow data structures and Python API structures
 * - Error handling, timeout, logging
 *
 * This service ISOLATES the Controller/API Route layer from the Python API.
 * Controllers should call this service, never the Python API directly.
 */

import axios, { AxiosInstance } from "axios";
import path from "path";
import fs from "fs";
import u from "@/utils";
import type {
  JobStatus,
  LocalizationJob,
  LocalizationJobResponse,
  CreateLocalizationJobRequest,
  CreatePythonJobRequest,
  PythonJobResponse,
} from "./localization/types";
import { TERMINAL_STATUSES } from "./localization/types";
import { v4 as uuidv4 } from "uuid";

// 鈹€鈹€ Configuration 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€
// Python API defaults (can be overridden via environment or DB settings)
const DEFAULT_PYTHON_API_URL = process.env.LOCALIZATION_API_URL || "http://127.0.0.1:10589";
const DEFAULT_TIMEOUT_MS = 30_000; // 30 seconds for HTTP requests
const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 1_000;

// 鈹€鈹€ Logger helper 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€
function log(level: "info" | "warn" | "error", message: string, data?: unknown): void {
  const prefix = `[LocalizationService]`;
  if (data !== undefined) {
    console[level](`${prefix} ${message}`, data);
  } else {
    console[level](`${prefix} ${message}`);
  }
}

// 鈹€鈹€ Axios instance with retry 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€
function createApiClient(baseUrl: string): AxiosInstance {
  const client = axios.create({
    baseURL: baseUrl,
    timeout: DEFAULT_TIMEOUT_MS,
    headers: {
      "Content-Type": "application/json",
    },
  });

  // Response interceptor for retry on network errors
  client.interceptors.response.use(undefined, async (error) => {
    const config = error.config;
    // Only retry on network errors, not HTTP errors
    if (!error.response && config) {
      config._retryCount = config._retryCount || 0;
      if (config._retryCount < MAX_RETRIES) {
        config._retryCount++;
        log("warn", `Retry ${config._retryCount}/${MAX_RETRIES} for ${config.url}`);
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
        return client.request(config);
      }
    }
    return Promise.reject(error);
  });

  return client;
}

// 鈹€鈹€ Main Service Class 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€

export class LocalizationService {
  private api: AxiosInstance;
  private pythonApiUrl: string;

  constructor(pythonApiUrl?: string) {
    this.pythonApiUrl = pythonApiUrl || DEFAULT_PYTHON_API_URL;
    this.api = createApiClient(this.pythonApiUrl);
    log("info", `Initialized with Python API at ${this.pythonApiUrl}`);
  }

  // 鈹€鈹€ Public Methods 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€

  /**
   * Create a new localization job.
   *
   * 1. Validates input
   * 2. Creates a database record
   * 3. Sends job to Python API
   * 4. Returns job ID for polling
   *
   * @param request - Job creation request from frontend
   * @returns The created job response
   */
  async createJob(request: CreateLocalizationJobRequest): Promise<LocalizationJobResponse> {
    const jobId = uuidv4();
    const now = Date.now();

    log("info", `Creating job ${jobId} for project ${request.projectId}`);

    // 1. Resolve input video absolute path
    const inputVideoAbsolute = this.resolveVideoPath(request.inputVideo);
    if (!fs.existsSync(inputVideoAbsolute)) {
      throw new Error(`Input video not found: ${inputVideoAbsolute}`);
    }
    log("info", `Input video resolved: ${inputVideoAbsolute}`);

    // 2. Create database record
    const dbRecord: Omit<LocalizationJob, "outputVideo" | "subtitleFile" | "audioFile" | "errorCode" | "errorMessage"> = {
      jobId,
      projectId: request.projectId,
      videoId: null, // Can be linked later
      status: "queued",
      stage: "",
      progress: 0,
      sourceLanguage: request.sourceLanguage,
      targetLanguage: request.targetLanguage,
      enableSubtitle: request.enableSubtitle ? 1 : 0,
      enableDubbing: request.enableDubbing ? 1 : 0,
      inputVideo: request.inputVideo,
      createdAt: now,
      updatedAt: now,
    };

    await u.db("o_localization_job").insert(dbRecord);
    log("info", `Database record created for job ${jobId}`);

    // 3. Build Python API request
    const pythonRequest: CreatePythonJobRequest = {
      jobId,
      inputVideo: inputVideoAbsolute,
      sourceLanguage: request.sourceLanguage,
      targetLanguage: request.targetLanguage,
      enableSubtitle: request.enableSubtitle,
      enableDubbing: request.enableDubbing,
      config: request.config || {},
    };

    // 4. Send to Python API (fire and forget - API handles async processing)
    try {
      await this.api.post("/jobs", pythonRequest);
      log("info", `Job ${jobId} accepted by Python API`);
    } catch (err: unknown) {
      // If Python API is unreachable, mark as failed
      const errorMsg = axios.isAxiosError(err)
        ? `Python API unreachable: ${err.message}`
        : `Failed to submit job: ${String(err)}`;
      log("error", errorMsg);
      await this.updateJobInDb(jobId, {
        status: "failed",
        errorMessage: errorMsg,
        errorCode: "PYTHON_API_ERROR",
      });
      throw new Error(errorMsg);
    }

    // 5. Return job info
    return this.toResponse(dbRecord as LocalizationJob);
  }

  /**
   * Get the current status of a localization job.
   *
   * For active jobs, polls the Python API for the latest status.
   * For terminal jobs, returns the cached database record.
   *
   * @param jobId - The job ID to query
   * @returns Current job status
   */
  async getJob(jobId: string): Promise<LocalizationJobResponse> {
    // 1. Get from database
    const dbRecord = await u.db("o_localization_job")
      .where("jobId", jobId)
      .first() as LocalizationJob | undefined;

    if (!dbRecord) {
      throw new Error(`Job not found: ${jobId}`);
    }

    // 2. If terminal, return cached
    if (TERMINAL_STATUSES.includes(dbRecord.status)) {
      return this.toResponse(dbRecord);
    }

    // 3. Poll Python API for latest status
    try {
      const pythonResponse = await this.api.get<PythonJobResponse>(`/jobs/${jobId}`);
      const pyData = pythonResponse.data;

      // 4. Update database if changed
      if (this.hasChanged(dbRecord, pyData)) {
        const updatedRecord: Partial<LocalizationJob> = {
          status: pyData.status,
          stage: pyData.stage,
          progress: pyData.progress,
          outputVideo: pyData.outputVideo,
          subtitleFile: pyData.subtitleFile,
          audioFile: pyData.audioFile,
          errorMessage: pyData.error,
          errorCode: pyData.error ? "PIPELINE_ERROR" : null,
          updatedAt: Date.now(),
        };
        await this.updateJobInDb(jobId, updatedRecord);

        // Merge updated fields into dbRecord for response
        Object.assign(dbRecord, updatedRecord);
      }
    } catch (err: unknown) {
      // If Python API is unreachable, log but don't fail - return cached status
      const errorMsg = axios.isAxiosError(err)
        ? `Failed to poll Python API: ${err.message}`
        : `Failed to poll job: ${String(err)}`;
      log("warn", errorMsg);
    }

    return this.toResponse(dbRecord);
  }

  /**
   * List localization jobs for a project.
   *
   * @param projectId - The project ID to filter by (optional, returns all if omitted)
   * @returns Array of job responses
   */
  async listJobs(projectId?: number): Promise<LocalizationJobResponse[]> {
    let query = u.db("o_localization_job").orderBy("createdAt", "desc");

    if (projectId !== undefined) {
      query = query.where("projectId", projectId);
    }

    const records = await query as LocalizationJob[];
    return records.map((r) => this.toResponse(r));
  }

  /**
   * Cancel a localization job.
   *
   * @param jobId - The job ID to cancel
   * @returns Updated job response
   */
  async cancelJob(jobId: string): Promise<LocalizationJobResponse> {
    const dbRecord = await u.db("o_localization_job")
      .where("jobId", jobId)
      .first() as LocalizationJob | undefined;

    if (!dbRecord) {
      throw new Error(`Job not found: ${jobId}`);
    }

    if (TERMINAL_STATUSES.includes(dbRecord.status)) {
      throw new Error(`Cannot cancel job in terminal state: ${dbRecord.status}`);
    }

    // Try to cancel on Python side
    try {
      await this.api.delete(`/jobs/${jobId}`);
    } catch (err: unknown) {
      log("warn", `Failed to cancel on Python API, marking as cancelled locally: ${String(err)}`);
    }

    // Update local status
    await this.updateJobInDb(jobId, {
      status: "cancelled",
      errorMessage: "Cancelled by user",
      updatedAt: Date.now(),
    });

    const updated = await u.db("o_localization_job")
      .where("jobId", jobId)
      .first() as LocalizationJob;

    return this.toResponse(updated);
  }

  /**
   * Check if the Python API is reachable.
   *
   * @returns true if the API is healthy
   */
  async healthCheck(): Promise<boolean> {
    try {
      const response = await this.api.get("/health");
      return response.data?.status === "ok";
    } catch {
      return false;
    }
  }

  // 鈹€鈹€ Private Helpers 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€

  /**
   * Resolve a relative video path to an absolute file path.
   *
   * Input: "oss/123/video/xxx.mp4"
   * Output: "D:/UserData/ToonFlow/data/oss/123/video/xxx.mp4"
   */
  private resolveVideoPath(relativePath: string): string {
    // Remove leading slash if present
    const cleanPath = relativePath.replace(/^\/+/, "");
    return u.getPath(cleanPath);
  }

  /**
   * Update job fields in the database.
   */
  private async updateJobInDb(jobId: string, updates: Partial<LocalizationJob>): Promise<void> {
    const updateData = { ...updates, updatedAt: Date.now() };
    await u.db("o_localization_job").where("jobId", jobId).update(updateData);
  }

  /**
   * Check if the Python API response differs from the cached database record.
   */
  private hasChanged(dbRecord: LocalizationJob, pyData: PythonJobResponse): boolean {
    return (
      dbRecord.status !== pyData.status ||
      dbRecord.stage !== pyData.stage ||
      dbRecord.progress !== pyData.progress ||
      dbRecord.outputVideo !== pyData.outputVideo ||
      dbRecord.subtitleFile !== pyData.subtitleFile ||
      dbRecord.audioFile !== pyData.audioFile ||
      dbRecord.errorMessage !== pyData.error
    );
  }

  /**
   * Convert a database record to a frontend-friendly response.
   */
  private toResponse(record: LocalizationJob): LocalizationJobResponse {
    return {
      jobId: record.jobId,
      projectId: record.projectId,
      videoId: record.videoId,
      status: record.status,
      stage: record.stage,
      progress: record.progress,
      sourceLanguage: record.sourceLanguage,
      targetLanguage: record.targetLanguage,
      enableSubtitle: record.enableSubtitle === 1,
      enableDubbing: record.enableDubbing === 1,
      inputVideo: record.inputVideo,
      outputVideo: record.outputVideo,
      subtitleFile: record.subtitleFile,
      audioFile: record.audioFile,
      errorCode: record.errorCode,
      errorMessage: record.errorMessage,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }
}

// 鈹€鈹€ Singleton export 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€
// Use a single instance throughout the application
let _instance: LocalizationService | null = null;

export function getLocalizationService(): LocalizationService {
  if (!_instance) {
    _instance = new LocalizationService();
  }
  return _instance;
}

export default LocalizationService;
