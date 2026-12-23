/**
 * At most `places` at work at once; others wait their turn, in order. Someone is turned away
 * only when the line itself is full or their turn doesn't come in time.
 */
export class WaitingLine {
  private busy = 0;
  private readonly line: (() => void)[] = [];

  constructor(
    private readonly places: number,
    private readonly maxWaiting: number,
    private readonly maxWaitMs: number,
  ) {}

  /** Resolves to `leave` (call it once done; again does nothing), or null when turned away. */
  enter(): Promise<(() => void) | null> {
    if (this.busy < this.places) {
      this.busy++;
      return Promise.resolve(this.leaver());
    }
    if (this.line.length >= this.maxWaiting) return Promise.resolve(null);
    return new Promise((resolve) => {
      const turn = () => {
        clearTimeout(timer);
        resolve(this.leaver());
      };
      const timer = setTimeout(() => {
        this.line.splice(this.line.indexOf(turn), 1);
        resolve(null);
      }, this.maxWaitMs);
      this.line.push(turn);
    });
  }

  private leaver(): () => void {
    let left = false;
    return () => {
      if (left) return;
      left = true;
      // The place passes straight to the next in line, so nobody can slip in between.
      const next = this.line.shift();
      if (next) next();
      else this.busy--;
    };
  }
}
