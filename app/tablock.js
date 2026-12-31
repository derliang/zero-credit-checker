// 同一個資料夾的同一個學期檔，同時只讓一個分頁編輯（Issue #323）。
// 編輯權用 Web Locks；分頁之間用 BroadcastChannel 通知「請交出」和「我存檔了」。不存任何資料。
// 瀏覽器沒有 Web Locks 時一律當作拿得到（照舊：靠存檔前的比對與備份）。

export const editKey = (store) => `zcc:${store.name}/${store.file}`;

export class EditLock {
  /**
   * onYield(key) 回傳 false＝這邊還有沒存下來的修改，不能交出；onSaved(key)＝持有者剛存檔。
   */
  constructor({ locks, channel, onYield = async () => true, onSaved = () => {}, timeout = 5000 } = {}) {
    this.locks = locks;
    this.channel = channel;
    this.onYield = onYield;
    this.onSaved = onSaved;
    this.timeout = timeout;
    this.held = new Map();      // key → 放掉鎖的函式
    this.waiting = new Map();   // key → 放棄排隊的 AbortController
  }

  open() {
    if (this.locks === undefined) this.locks = globalThis.navigator?.locks ?? null;
    if (this.channel === undefined) {
      this.channel = this.locks && globalThis.BroadcastChannel ? new BroadcastChannel('zcc-tabs') : null;
      this.channel?.unref?.();   // Node（測試）裡不要讓行程停不下來
    }
    if (this.channel && !this.channel.onmessage) this.channel.onmessage = (e) => { this.receive(e.data); };
  }

  async receive({ type, key } = {}) {
    if (type === 'saved' && !this.held.has(key)) this.onSaved(key);
    else if (type === 'busy') this.waiting.get(key)?.abort();
    else if (type === 'yield' && this.held.has(key)) {
      if (await this.onYield(key)) this.release(key);
      else this.channel.postMessage({ type: 'busy', key });
    }
  }

  /** 拿得到回傳 true；別的分頁拿著回傳 false（不排隊） */
  claim(key) {
    this.open();
    if (!this.locks || this.held.has(key)) return Promise.resolve(true);
    return this.request(key, { ifAvailable: true });
  }

  /** 請持有的分頁存檔後交出；沒有回應或它交不出來回傳 false。不強搶，避免蓋掉對方還沒寫入的修改 */
  async takeOver(key) {
    this.open();
    if (!this.locks || this.held.has(key)) return true;
    if (this.waiting.has(key)) return false;
    const giveUp = new AbortController();
    this.waiting.set(key, giveUp);
    const granted = this.request(key, { signal: giveUp.signal });
    this.channel?.postMessage({ type: 'yield', key });
    const timer = setTimeout(() => giveUp.abort(), this.timeout);
    try { return await granted; } finally { clearTimeout(timer); this.waiting.delete(key); }
  }

  request(key, options) {
    return new Promise((resolve) => {
      this.locks.request(key, options, (lock) => {
        if (!lock) { resolve(false); return undefined; }
        return new Promise((release) => { this.held.set(key, release); resolve(true); });
      }).catch(() => resolve(false));
    });
  }

  release(key) {
    this.held.get(key)?.();
    this.held.delete(key);
  }

  /** 換到別的資料檔後，放掉其他的編輯權 */
  keepOnly(key) {
    for (const k of [...this.held.keys()]) if (k !== key) this.release(k);
  }

  saved(key) {
    if (this.held.has(key)) this.channel?.postMessage({ type: 'saved', key });
  }
}
