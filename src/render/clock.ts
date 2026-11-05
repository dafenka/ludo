/** A tween/wait that can also be finished early (used to skip the intro). */
export type Tween = Promise<void> & { finish: () => void };

interface Task {
  start: number;
  dur: number;
  update?: (t: number) => void;
  resolve: () => void;
  done: boolean;
}

/**
 * Game time that only advances while the game is running (pause freezes it).
 * Every animation and every bot delay goes through here, so a restart can simply
 * drop all pending tasks: async chains waiting on them never resume.
 */
export class Clock {
  now = 0;
  private tasks: Task[] = [];

  advance(dtMs: number): void {
    this.now += dtMs;
    if (this.tasks.length === 0) return;
    const running = this.tasks;
    this.tasks = [];
    const keep: Task[] = [];
    for (const task of running) {
      if (task.done) continue;
      const t = task.dur <= 0 ? 1 : Math.min(1, (this.now - task.start) / task.dur);
      task.update?.(t);
      if (t >= 1) {
        task.done = true;
        task.resolve();
      } else keep.push(task);
    }
    // Tasks created inside callbacks were pushed onto the fresh array.
    this.tasks = keep.concat(this.tasks);
  }

  tween(durMs: number, update?: (t: number) => void): Tween {
    let task!: Task;
    const promise = new Promise<void>((resolve) => {
      task = { start: this.now, dur: Math.max(0, durMs), update, resolve, done: false };
    }) as Tween;
    promise.finish = () => {
      if (task.done) return;
      task.update?.(1);
      task.done = true;
      task.resolve();
    };
    update?.(0);
    if (task.dur === 0) promise.finish();
    else this.tasks.push(task);
    return promise;
  }

  wait(ms: number): Tween {
    return this.tween(ms);
  }

  /** Forget every pending task without resolving it. */
  reset(): void {
    for (const t of this.tasks) t.done = true;
    this.tasks = [];
  }

  get busy(): boolean {
    return this.tasks.length > 0;
  }
}
