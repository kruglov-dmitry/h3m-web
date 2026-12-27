// Small text values under one prefix. Falls back to memory when the browser refuses storage.
const prefix = 'valley-pilot:';
const memory = new Map<string, string>();
let working = true;

export const persistent = () => working;

export function read<T>(name: string): T | undefined {
  let text = memory.get(name);
  try { text ??= localStorage.getItem(prefix + name) ?? undefined; } catch { working = false; }
  if (text === undefined) return undefined;
  try { return JSON.parse(text) as T; } catch { return undefined; }
}

export function write(name: string, value: unknown) {
  const text = JSON.stringify(value);
  try {
    localStorage.setItem(prefix + name, text);
    memory.delete(name);
  } catch {
    working = false;
    memory.set(name, text);
  }
}

export function remove(name: string) {
  memory.delete(name);
  try { localStorage.removeItem(prefix + name); } catch { working = false; }
}

export function names(start: string): string[] {
  const found = new Set(Array.from(memory.keys()));
  try {
    for (let i = 0; i < localStorage.length; ++i) {
      const key = localStorage.key(i);
      if (key?.startsWith(prefix)) found.add(key.slice(prefix.length));
    }
  } catch { working = false; }
  return Array.from(found).filter(name => name.startsWith(start));
}
