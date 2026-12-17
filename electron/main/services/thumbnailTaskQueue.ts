import type { TaskPriority, ThumbnailVariant } from '../../../src/shared/types/domain.js';

const PRIORITY_WEIGHT: Record<TaskPriority, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};

export interface QueuedThumbnailJob {
  taskKey: string;
  imageId: string;
  variant: ThumbnailVariant;
  priority: TaskPriority;
  epoch: number;
  enqueuedAt: number;
  cancelled: boolean;
  execute: (isStillValid: () => boolean) => Promise<void>;
}

export class ThumbnailTaskQueue {
  private concurrency = 3;
  private currentEpoch = 1;
  private queue: QueuedThumbnailJob[] = [];
  private queuedMap = new Map<string, QueuedThumbnailJob>();
  private activeJobs = new Map<string, QueuedThumbnailJob>();
  private deletedImageIds = new Set<string>();
  private waiters: Array<() => void> = [];

  public setConcurrency(limit: number): void {
    this.concurrency = Math.max(2, Math.min(4, Math.floor(limit)));
    this.pump();
  }

  public getConcurrency(): number {
    return this.concurrency;
  }

  public getCurrentEpoch(): number {
    return this.currentEpoch;
  }

  public advanceEpoch(): number {
    this.currentEpoch += 1;
    // Drop queued tasks from stale navigation epochs so new viewport gets immediate bandwidth
    const remaining: QueuedThumbnailJob[] = [];
    for (const job of this.queue) {
      if (job.epoch < this.currentEpoch && job.priority !== 'LOW') {
        job.cancelled = true;
        this.queuedMap.delete(job.taskKey);
      } else {
        remaining.push(job);
      }
    }
    this.queue = remaining;
    return this.currentEpoch;
  }

  public markImageDeleted(imageId: string): void {
    this.deletedImageIds.add(imageId);
    this.cancelTasks([imageId]);
  }

  public clearImageDeletedFlag(imageId: string): void {
    this.deletedImageIds.delete(imageId);
  }

  public isImageDeleted(imageId: string): boolean {
    return this.deletedImageIds.has(imageId);
  }

  public enqueue(params: {
    imageId: string;
    variant: ThumbnailVariant;
    priority: TaskPriority;
    epoch?: number;
    execute: (isStillValid: () => boolean) => Promise<void>;
  }): boolean {
    if (this.deletedImageIds.has(params.imageId)) {
      return false;
    }

    const taskKey = `${params.imageId}:${params.variant}`;
    const targetEpoch = params.epoch ?? this.currentEpoch;

    if (this.activeJobs.has(taskKey)) {
      return false;
    }

    const existing = this.queuedMap.get(taskKey);
    if (existing) {
      // Dynamic reprioritization if the new request is higher priority or fresher epoch
      if (
        PRIORITY_WEIGHT[params.priority] < PRIORITY_WEIGHT[existing.priority] ||
        targetEpoch > existing.epoch
      ) {
        existing.priority = params.priority;
        existing.epoch = targetEpoch;
        this.sortQueue();
      }
      return false;
    }

    const job: QueuedThumbnailJob = {
      taskKey,
      imageId: params.imageId,
      variant: params.variant,
      priority: params.priority,
      epoch: targetEpoch,
      enqueuedAt: Date.now(),
      cancelled: false,
      execute: params.execute,
    };

    this.queue.push(job);
    this.queuedMap.set(taskKey, job);
    this.sortQueue();
    this.pump();
    return true;
  }

  public cancelTasks(imageIds?: string[]): number {
    if (!imageIds || imageIds.length === 0) {
      const count = this.queue.length + this.activeJobs.size;
      for (const job of this.queue) {
        job.cancelled = true;
      }
      for (const job of this.activeJobs.values()) {
        job.cancelled = true;
      }
      this.queue = [];
      this.queuedMap.clear();
      this.notifyIfIdle();
      return count;
    }

    const targetSet = new Set(imageIds);
    let cancelledCount = 0;

    this.queue = this.queue.filter((job) => {
      if (targetSet.has(job.imageId)) {
        job.cancelled = true;
        this.queuedMap.delete(job.taskKey);
        cancelledCount++;
        return false;
      }
      return true;
    });

    for (const job of this.activeJobs.values()) {
      if (targetSet.has(job.imageId)) {
        job.cancelled = true;
        cancelledCount++;
      }
    }

    this.notifyIfIdle();
    return cancelledCount;
  }

  public getStats(): { queued: number; active: number; epoch: number } {
    return {
      queued: this.queue.length,
      active: this.activeJobs.size,
      epoch: this.currentEpoch,
    };
  }

  public async waitForIdle(): Promise<void> {
    if (this.queue.length === 0 && this.activeJobs.size === 0) {
      return;
    }
    return new Promise<void>((resolve) => {
      this.waiters.push(resolve);
    });
  }

  private sortQueue(): void {
    this.queue.sort((a, b) => {
      const pDiff = PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority];
      if (pDiff !== 0) return pDiff;
      const eDiff = b.epoch - a.epoch;
      if (eDiff !== 0) return eDiff;
      return a.enqueuedAt - b.enqueuedAt;
    });
  }

  private pump(): void {
    while (this.activeJobs.size < this.concurrency && this.queue.length > 0) {
      const job = this.queue.shift();
      if (!job) break;
      this.queuedMap.delete(job.taskKey);

      if (job.cancelled || this.deletedImageIds.has(job.imageId)) {
        continue;
      }

      this.activeJobs.set(job.taskKey, job);

      const isStillValid = () =>
        !job.cancelled && !this.deletedImageIds.has(job.imageId);

      void job
        .execute(isStillValid)
        .catch(() => {
          // Worker errors are recorded by ThumbnailService
        })
        .finally(() => {
          this.activeJobs.delete(job.taskKey);
          this.pump();
          this.notifyIfIdle();
        });
    }
  }

  private notifyIfIdle(): void {
    if (this.queue.length === 0 && this.activeJobs.size === 0) {
      const callbacks = this.waiters.splice(0, this.waiters.length);
      for (const cb of callbacks) cb();
    }
  }
}

export const thumbnailTaskQueue = new ThumbnailTaskQueue();
