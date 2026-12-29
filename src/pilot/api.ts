// The browser side of docs/valley-api.openapi.yaml.
import { read, write } from './storage';

export type OpponentPreset = 'standard' | 'challenging' | 'hard';
export type OpponentRequest = { preset: OpponentPreset } | { preset: 'custom'; categories: Record<string, string> };
export type OpponentCapability = {
  levels: string[];
  categories: string[];
  presets: Record<OpponentPreset, Record<string, string>>;
};
export type OpponentInfo = { requested: OpponentRequest; resolved: Record<string, string> };

export type Play = {
  id: string;
  map_code: string;
  name: string; // The map's title in the game.
  file_name: string;
  town: string | null; // The player's own town, where it is known.
  created_at: string;
  downloaded_at: string | null; // This browser's first download.
  questionnaire_version: number;
  feedback_revision: number;
  enjoyment: number | null;
  outcome: Outcome | null;
  opponent?: OpponentInfo;
};
export type MapInfo = Pick<Play, 'map_code' | 'name' | 'file_name' | 'town' | 'opponent'>;
export type Outcome = 'won' | 'lost' | 'stopped' | 'in_progress' | 'load_failed' | 'crashed' | 'not_played';
// Questionnaire version 2. Nothing is required, and fields this page does not know are kept.
export type Answers = { [field: string]: string | number | string[] | undefined };
export type FeedbackState = { questionnaire_version: number; revision: number; answers: Answers | null };

// The same build uses the public service on its published origin and a same-origin API elsewhere.
declare const __VALLEY_API__: string;
declare const __VALLEY_PAGE__: string;
export const remote = location.origin === __VALLEY_PAGE__;
const base = `${remote ? __VALLEY_API__ : ''}/api`;

export const codePattern = /^[A-HJ-NP-Z2-9]{10}$/;
export const downloadUrl = (code: string) => `${base}/maps/${code}/download`;
export const previewUrl = (code: string) => `${base}/maps/${code}/preview`;
export const eventsUrl = `${base}/events`;

// Whether the latest request found no service.
let down = false;
export const unreachable = () => down;

// code is one of the contract's problem codes, 'network' when no answer arrived,
// or 'unknown' when something other than the service answered.
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, readonly retryAfter = 0, readonly reference = '') {
    super(code);
  }
}

async function send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}, timeout = 20_000) {
  if (method !== 'GET') headers['X-Valley-Request'] = '1';
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  try {
    const response = await fetch(base + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      credentials: remote ? 'include' : 'same-origin', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(timeout),
    });
    const text = await response.text();
    // A gateway answers for a service that is not there: with its own page, not with a problem code.
    down = response.status >= 502 && !text.startsWith('{');
    if (!down) return { response, text };
  } catch {
    down = true;
  }
  throw new ApiError(0, 'network');
}

async function call<T>(...request: Parameters<typeof send>): Promise<{ status: number; data: T }> {
  const { response, text } = await send(...request);
  let data: unknown;
  try { data = text ? JSON.parse(text) : undefined; } catch { data = undefined; }
  if (response.ok && (response.status === 204 || (data && typeof data === 'object')))
    return { status: response.status, data: data as T };
  const problem = (data ?? {}) as { code?: unknown; request_id?: unknown };
  const code = !response.ok && typeof problem.code === 'string' ? problem.code
    : response.status === 401 ? 'session_required' : response.status === 429 ? 'limited' : 'unknown';
  const after = Number(response.headers.get('Retry-After'));
  throw new ApiError(response.status, code, Number.isFinite(after) && after > 0 ? after : 0,
    typeof problem.request_id === 'string' ? problem.request_id : '');
}

// Remembers that this browser once had a session, so that a later 401 means it expired.
export const hadSession = () => read<boolean>('session') === true;

let opening: Promise<void> | undefined;
export function openSession() {
  opening ??= call<void>('POST', '/session').then(() => write('session', true)).finally(() => { opening = undefined; });
  return opening;
}

function checkMap<T extends MapInfo>(map: T) {
  if (!codePattern.test(map.map_code) || typeof map.name !== 'string' || typeof map.file_name !== 'string')
    throw new ApiError(200, 'unknown');
  return map;
}
function checkPlay(play: Play) {
  if (typeof play.id !== 'string') throw new ApiError(200, 'unknown');
  return checkMap(play);
}

export async function readOptions() {
  const { data } = await call<{ towns: string[]; reminder_hours: number; profile_version?: number; opponent?: OpponentCapability }>('GET', '/options');
  if (!Array.isArray(data.towns) || !data.towns.every(town => typeof town === 'string')) throw new ApiError(200, 'unknown');
  if (data.opponent) {
    const { levels, categories, presets } = data.opponent;
    const strings = (value: unknown): value is string[] => Array.isArray(value)
      && value.length > 0 && value.every(item => typeof item === 'string') && new Set(value).size === value.length;
    if (!strings(levels) || !strings(categories) || !presets ||
        !(['standard', 'challenging', 'hard'] as const).every(preset => {
          const map = presets[preset];
          return map && Object.keys(map).length === categories.length && categories.every(name => levels.includes(map[name]));
        })) delete data.opponent;
  }
  return data;
}

export const readMap = async (code: string) => checkMap((await call<MapInfo>('GET', `/maps/${code}`)).data);

export async function startPlay(key: string, mapCode?: string, town?: string, opponent?: OpponentRequest) {
  const body = mapCode ? { map_code: mapCode } : { ...(town && { town }), ...(opponent && { opponent }) };
  const { status, data } = await call<Play>('POST', '/plays', body,
    { 'Idempotency-Key': key }, 90_000);
  return { created: status === 201, play: checkPlay(data) };
}

export async function listPlays(cursor?: string) {
  const { data } = await call<{ items: Play[]; next_cursor: string | null }>('GET',
    '/plays' + (cursor ? `?${new URLSearchParams({ cursor })}` : ''));
  if (!Array.isArray(data.items)) throw new ApiError(200, 'unknown');
  data.items.forEach(checkPlay);
  return data;
}

const playPath = (id: string) => `/plays/${encodeURIComponent(id)}`;
export const readFeedback = async (id: string) => (await call<FeedbackState>('GET', `${playPath(id)}/feedback`)).data;
export const saveFeedback = async (id: string, base: number, answers: Answers) =>
  (await call<FeedbackState>('PUT', `${playPath(id)}/feedback`,
    { questionnaire_version: 2, base_revision: base, answers })).data;
// Merges a few answers into the saved ones.
export const addAnswers = async (id: string, answers: Answers) =>
  (await call<FeedbackState>('PATCH', `${playPath(id)}/feedback`, { answers })).data;
export const hidePlay = async (id: string) => { await call('POST', `${playPath(id)}/hide`); };
export const deletePlay = async (id: string) => { await call('DELETE', playPath(id)); };
