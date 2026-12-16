import fs from 'fs';
import path from 'path';
import { Worker } from 'worker_threads';
import type { ImageProcessResult, ImageProcessTask } from '../../../src/shared/types/ipc.js';

interface PendingJob {
  resolve: (value: ImageProcessResult) => void;
  reject: (reason?: unknown) => void;
}

/**
 * Manages background worker_threads execution for non-blocking media metadata
 * extraction and future Python/node-graph processing pipelines.
 */
export class ImageWorkerHost {
  private worker: Worker | null = null;
  private pendingJobs = new Map<string, PendingJob>();
  private jobCounter = 0;

  private ensureWorker(): Worker | null {
    if (this.worker) return this.worker;

    const workerScript = path.resolve(
      process.cwd(),
      'dist',
      'electron',
      'main',
      'workers',
      'imageProcessor.worker.cjs'
    );

    if (!fs.existsSync(workerScript)) {
      return null;
    }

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

    this.worker = worker;
    return worker;
  }

  public async runTask(task: ImageProcessTask): Promise<ImageProcessResult> {
    const worker = this.ensureWorker();
    if (!worker) {
      return {
        success: false,
        error: 'Worker bundle unavailable in current runtime mode.',
      };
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
