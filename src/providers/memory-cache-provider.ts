import { ICacheProvider } from '../contracts';

interface Entry {
  value: string;
  expiresAt: number;
}

export class MemoryCacheProvider implements ICacheProvider {
  private readonly _store = new Map<string, Entry>();

  public async get(key: string): Promise<string | null> {
    const entry = this._store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this._store.delete(key);
      return null;
    }
    return entry.value;
  }

  public async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    this._store.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  public async del(key: string): Promise<void> {
    this._store.delete(key);
  }

  public async delByPrefix(prefix: string): Promise<void> {
    for (const key of this._store.keys()) {
      if (key.startsWith(prefix)) this._store.delete(key);
    }
  }
}
