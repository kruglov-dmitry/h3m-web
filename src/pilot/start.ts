// Starting a play. One stored key per action survives lost answers and reloads until the outcome is known.
import { ApiError, hadSession, openSession, startPlay } from './api';
import { read, remove, write } from './storage';

type Pending = { key: string; started: number; failures: number; town?: string };
const hour = 3_600_000;
const slot = (mapCode?: string) => `pending:${mapCode ?? 'new'}`;

function current(mapCode?: string) {
  const found = read<Pending>(slot(mapCode));
  return found && Date.now() - found.started < hour ? found : undefined;
}
export const unfinished = (mapCode?: string) => current(mapCode) !== undefined;
// The town of the new map still being asked for.
export const unfinishedTown = () => current()?.town;

const wait = (seconds: number) => new Promise(resolve => setTimeout(resolve, seconds * 1000));

export type Progress = { waiting(): void; expired(): void };

// town is only for a new map. Without it the town is random.
export async function start(mapCode: string | undefined, town: string | undefined, progress: Progress) {
  let pending = current(mapCode);
  const fresh = () => {
    pending = { key: crypto.randomUUID(), started: Date.now(), failures: 0, town };
    write(slot(mapCode), pending);
    return pending;
  };
  const forget = () => remove(slot(mapCode));
  if (!pending || pending.town !== town) fresh(); // A key stands for one request.
  let drops = 0, sessions = 0;
  const deadline = Date.now() + 120_000;
  for (;;) {
    try {
      const result = await startPlay(pending!.key, mapCode, town);
      forget();
      return result;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      switch (error.code) {
        case 'session_required':
          // A key belongs to its session, so the same one is safe in the next session.
          if (sessions++) throw error;
          if (hadSession()) progress.expired();
          await openSession();
          continue;
        case 'pending':
          if (Date.now() > deadline) throw error;
          progress.waiting();
          await wait(Math.min(error.retryAfter || 2, 30));
          continue;
        case 'network':
          if (drops++ >= 2) throw error;
          progress.waiting();
          await wait(drops);
          continue;
        case 'limited': // Refused before any work.
        case 'daily_limit':
        case 'site_full':
          throw error;
        case 'unavailable':
        case 'internal_error':
        case 'unknown':
          // The map may still exist, so keep the key once. Repeated, this is the key's final answer.
          if (++pending!.failures >= 2) forget();
          else write(slot(mapCode), pending);
          throw error;
        default:
          forget();
          throw error;
      }
    }
  }
}
