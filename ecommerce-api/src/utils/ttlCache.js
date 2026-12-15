// Chhota in-memory cache: TTL + "ek hi query" (stampede protection)
class TTLCache {
  constructor({ maxEntries = 200 } = {}) {
    this.maxEntries = maxEntries;
    this.map = new Map();
  }

  // loader() sirf tab chalta hai jab cache mein nahi hai. ttlMs <= 0 = cache band
  async getOrLoad(key, ttlMs, loader) {
    if (!(ttlMs > 0)) return { data: await loader(), hit: false };

    const now = Date.now();
    const entry = this.map.get(key);
    if (entry && entry.expiresAt > now) {
      return { data: await entry.promise, hit: true }; // chal rahi query ka bhi intezaar yahin
    }

    const promise = loader();
    this.map.set(key, { promise, expiresAt: now + ttlMs });
    this.#trim();

    try {
      return { data: await promise, hit: false };
    } catch (err) {
      if (this.map.get(key)?.promise === promise) this.map.delete(key); // error cache nahi karte
      throw err;
    }
  }

  #trim() {
    if (this.map.size <= this.maxEntries) return;
    const now = Date.now();
    for (const [k, e] of this.map) if (e.expiresAt <= now) this.map.delete(k);
    while (this.map.size > this.maxEntries) this.map.delete(this.map.keys().next().value);
  }

  clear() {
    this.map.clear();
  }

  get size() {
    return this.map.size;
  }
}

module.exports = { TTLCache };