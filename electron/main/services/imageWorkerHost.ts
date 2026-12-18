import fs from 'fs';
import path from 'path';
import { Worker } from 'worker_threads';
import type { ImageProcessResult, ImageProcessTask } from '../../../src/shared/types/ipc.js';
import { executeImageTask } from '../workers/imageProcessor.worker.js';

interface PendingJob {
  resolve: (value: ImageProcessResult) => void;
  reject: (reason?: unknown) => void;
}

/**
 * Manages background worker_threads execution for non-blocking media metadata
 * extraction, WebP thumbnail generation, and future Python/node-graph pipelines.
 */
export class ImageWorkerHost {
  private worker: Worker | null = null;
  private pendingJobs = new Map<string, PendingJob>();
  private jobCounter = 0;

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
          this.pendingJobs.delete(msg.id);
          pending.resolve(msg.result);
        }
      });

      worker.on('error', (err) => {
        for (const [, pending] of this.pendingJobs) {
          pending.reject(err);
        }
        this.pendingJobs.clear();
        this.worker = null;
      });

      worker.on('exit', (code) => {
        if (this.pendingJobs.size > 0) {
          const exitErr = new Error(`Image worker exited unexpectedly (code ${code})`);
          for (const [, pending] of this.pendingJobs) {
            pending.reject(exitErr);
          }
          this.pendingJobs.clear();
        }
        this.worker = null;
      });

      this.worker = worker;
      return worker;
    } catch {
      return null;
    }
  }

  public async runTask(task: ImageProcessTask): Promise<ImageProcessResult> {
    const worker = this.ensureWorker();
    if (!worker) {
      // Fallback to in-process async execution when compiled worker CJS is unavailable (e.g., tests)
      return executeImageTask(task);
    }

    const id = `job-${++this.jobCounter}`;
    return new Promise<ImageProcessResult>((resolve, reject) => {
      this.pendingJobs.set(id, { resolve, reject });
      worker.postMessage({ id, task });
    });
  }

  public async terminate(): Promise<void> {
    if (this.worker) {
      await this.worker.terminate();
      this.worker = null;
    }
    this.pendingJobs.clear();
  }
}

export const imageWorkerHost = new ImageWorkerHost();
