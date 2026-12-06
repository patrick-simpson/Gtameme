// Code that is not needed for the first frame lives in its own script (a dynamic import) and is fetched after the
// game has started, one script at a time, in the browser's idle time, so it is parsed before anyone opens it and its
// first use has no wait and no hitch. If it is wanted sooner (the player sits down at once), the caller's own
// import() runs it straight away; a second import() of the same module is free.

type Job = () => Promise<unknown>;
const queue: Job[] = [];
let started = false, running = false;

const idle = (fn: () => void): void => {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(() => fn(), { timeout: 4000 });
  else setTimeout(fn, 200);
};

function next(): void {
  if (running || !started) return;
  const job = queue.shift();
  if (!job) return;
  running = true;
  idle(() => { job().catch((e: unknown) => console.warn('prefetch failed', e)).finally(() => { running = false; next(); }); });
}

/** Fetch (and run) a split-off script in idle time once the game has started. Use the same import() as the real use. */
export function prefetch(job: Job): void { queue.push(job); next(); }

/** The game is playable: start the idle fetches a few seconds later, after the opening downloads have had the line. */
export function startPrefetch(delayMs = 4000): void {
  if (started) return;
  setTimeout(() => { started = true; next(); }, delayMs);
}
