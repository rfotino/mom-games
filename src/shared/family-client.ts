export type FamilyGame = 'words' | 'hearts' | 'spades' | 'columns';

export interface FamilyView<Game> {
  id: string;
  revision: number;
  players: string[];
  host: number | null;
  activeSeats?: number[];
  seat: number | null;
  started: boolean;
  game: Game | null;
}

const transient = new Map<string,string>();

export function readRoomSetting(game: FamilyGame, field: string): string {
  const key = 'parlor.' + game + '.family.' + field;
  for (const area of ['localStorage','sessionStorage'] as const) {
    try {
      const value = window[area].getItem(key);
      if (value) return value;
    } catch {}
  }
  return transient.get(key) || '';
}

export function writeRoomSetting(game: FamilyGame, field: string, value: string) {
  const key = 'parlor.' + game + '.family.' + field;
  transient.set(key,value);
  for (const area of ['localStorage','sessionStorage'] as const) {
    try {
      if (value) window[area].setItem(key,value);
      else window[area].removeItem(key);
    } catch {}
  }
}

export function seatKey(game: FamilyGame, key: string) {
  const saved = readRoomSetting(game,key);
  if (saved) return saved;
  const secret = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2,'0')).join('');
  writeRoomSetting(game,key,secret);
  return secret;
}

export class RoomError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

export async function requestRoom<Game>(game: FamilyGame, path: string, secret: string, body?: unknown): Promise<FamilyView<Game>> {
  const headers: Record<string,string> = {'Accept':'application/json'};
  if (game === 'words') headers['X-Word-Room-Version'] = '2';
  if (secret) headers.Authorization = 'Bearer ' + secret;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const abort = new AbortController();
  const timeout = window.setTimeout(()=>abort.abort(), 8500);
  try {
    const api = game === 'columns' ? './api/rooms' : './api/' + game + '/rooms';
    const response = await fetch(api + path, {method:body === undefined ? 'GET' : 'POST',
      headers, body: body === undefined ? undefined : JSON.stringify(body), cache:'no-store',
      credentials:'omit', signal:abort.signal});
    const data = await response.json().catch(()=>null);
    if (!response.ok || !data || typeof data.id !== 'string' || !Array.isArray(data.players)) {
      throw new RoomError(data?.error ? response.status : 503,
        typeof data?.error === 'string' ? data.error : 'The room service is unavailable. Please try again.');
    }
    return data as FamilyView<Game>;
  } finally { clearTimeout(timeout); }
}
