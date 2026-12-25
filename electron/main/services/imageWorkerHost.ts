import fs from 'fs';
import path from 'path';
import { Worker } from 'worker_threads';
import type { ImageProcessResult, ImageProcessTask } from '../../../src/shared/types/ipc.js';
import { executeImageTask } from '../workers/imageProcessor.worker.js';

interface PendingJob {
  resolve: (value: ImageProcessResult) => void;
  reject: (reason?: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
}

const DEFAULT_TASK_TIMEOUT_MS = 30_000;

/**
 * Manages background worker_threads execution for non-blocking media metadata
 * extraction, WebP thumbnail generation, and future Python/node-graph pipelines.
 */
export class ImageWorkerHost {
  private worker: Worker | null = null;
  private pendingJobs = new Map<string, PendingJob>();
  private jobCounter = 0;

  private rejectAllPending(err: Error): void {
    for (const [, pending] of this.pendingJobs) {
      clearTimeout(pending.timer);
      pending.reject(err);
    }
    this.pendingJobs.clear();
  }

  private ensureWorker(): Worker | null {
    if (process.env.NODE_ENV === 'test') {
      return null;
    }
    if (this.worker) return this.worker;

    const candidates = [
      path.resolve(__dirname, '../workers/imageProcessor.worker.cjs'),
      path.resolve(process.cwd(), 'dist/electron/main/workers/imageProcessor.worker.cjs'),
    ];
    const workerScript = candidates.find((candidate) => fs.existsSync(candidate));

    if (!workerScript) {
      return null;
    }

    try {
      const worker = new Worker(workerScript);
      worker.on('message', (msg: { id: string; result: ImageProcessResult }) => {
        const pending = this.pendingJobs.get(msg.id);
        if (pending) {
          clearTimeout(pending.timer);
          this.pendingJobs.delete(msg.id);
          pending.resolve(msg.result);
        }
      });

      worker.on('error', (err) => {
        this.rejectAllPending(err);
        this.worker = null;
      });

      worker.on('exit', (code) => {
        if (this.pendingJobs.size > 0) {
          this.rejectAllPending(new Error(`Image worker exited unexpectedly (code ${code})`));
        }
        this.worker = null;
      });

      this.worker = worker;
      return worker;
    } catch (err) {
      console.warn('[ImageWorkerHost] Failed to start worker thread; falling back in-process:', err);
      return null;
    }
  }

  public async runTask(
    task: ImageProcessTask,
    timeoutMs: number = DEFAULT_TASK_TIMEOUT_MS
  ): Promise<ImageProcessResult> {
    const worker = this.ensureWorker();
    if (!worker) {
      // Fallback to in-process async execution when compiled worker CJS is unavailable (e.g., tests)
      return executeImageTask(task);
    }

    const id = `job-${++this.jobCounter}`;
    return new Promise<ImageProcessResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        const pending = this.pendingJobs.get(id);
        if (!pending) return;
        this.pendingJobs.delete(id);
        pending.reject(new Error(`Image worker task timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pendingJobs.set(id, { resolve, reject, timer });
      worker.postMessage({ id, task });
    });
  }

  public async terminate(): Promise<void> {
    if (this.worker) {
      const w = this.worker;
      this.worker = null;
      this.rejectAllPending(new Error('Image worker terminated during shutdown'));
      await w.terminate();
      return;
    }
    this.rejectAllPending(new Error('Image worker terminated during shutdown'));
  }
}

export const imageWorkerHost = new ImageWorkerHost();
