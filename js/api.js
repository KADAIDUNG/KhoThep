// ============================================================
// LỚP KẾT NỐI API GOOGLE SHEETS + BỘ NHỚ ĐỆM INDEXEDDB SIÊU NHANH
// ============================================================

const SteelCache = {
    _openDB() {
        return new Promise((resolve, reject) => {
            if (!window.indexedDB) return resolve(null);
            const req = indexedDB.open(window.APP_CONFIG.CACHE_DB_NAME, 1);
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains(window.APP_CONFIG.CACHE_STORE_NAME)) {
                    db.createObjectStore(window.APP_CONFIG.CACHE_STORE_NAME);
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null);
        });
    },

    async get() {
        try {
            const db = await this._openDB();
            if (!db) return null;
            return await new Promise((resolve) => {
                const tx = db.transaction(window.APP_CONFIG.CACHE_STORE_NAME, 'readonly');
                const store = tx.objectStore(window.APP_CONFIG.CACHE_STORE_NAME);
                const req = store.get(window.APP_CONFIG.CACHE_KEY);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => resolve(null);
            });
        } catch {
            return null;
        }
    },

    async set(data) {
        try {
            const db = await this._openDB();
            if (!db) return;
            const payload = { savedAt: Date.now(), data };
            await new Promise((resolve) => {
                const tx = db.transaction(window.APP_CONFIG.CACHE_STORE_NAME, 'readwrite');
                const store = tx.objectStore(window.APP_CONFIG.CACHE_STORE_NAME);
                store.put(payload, window.APP_CONFIG.CACHE_KEY);
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
            });
        } catch {
            // ignore storage errors
        }
    },

    async clear() {
        try {
            const db = await this._openDB();
            if (!db) return;
            await new Promise((resolve) => {
                const tx = db.transaction(window.APP_CONFIG.CACHE_STORE_NAME, 'readwrite');
                const store = tx.objectStore(window.APP_CONFIG.CACHE_STORE_NAME);
                store.delete(window.APP_CONFIG.CACHE_KEY);
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
            });
        } catch {
            // ignore
        }
    }
};

const SteelAPI = {
    async fetchLive(forceRefresh = false) {
        const apiUrl = getApiUrl();
        if (!apiUrl) return null;

        const sep = apiUrl.includes('?') ? '&' : '?';
        const url = `${apiUrl}${sep}action=getSteelData${forceRefresh ? '&forceRefresh=1' : ''}&_t=${Date.now()}`;
        const res = await fetch(url, { method: 'GET', redirect: 'follow' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (json && json.error) throw new Error(json.error);
        return json;
    },

    async loadSnapshot() {
        // 1. Dùng biến toàn cục từ data/snapshot.js (chạy mượt kể cả khi mở file:// trực tiếp)
        if (window.__STEEL_SNAPSHOT__) {
            return JSON.parse(JSON.stringify(window.__STEEL_SNAPSHOT__));
        }
        // 2. Fallback fetch data/snapshot.json (khi chạy trên web server)
        try {
            const res = await fetch('data/snapshot.json');
            if (res.ok) return await res.json();
        } catch {
            // ignore
        }
        return null;
    },

    async postAction(action, payload) {
        const apiUrl = getApiUrl();
        if (!apiUrl) {
            return { mode: 'LOCAL', status: 'SUCCESS' };
        }
        // Dùng text/plain để tránh CORS preflight OPTIONS với Google Apps Script Web App
        const res = await fetch(apiUrl, {
            method: 'POST',
            redirect: 'follow',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({ action, ...payload })
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        try {
            const parsed = JSON.parse(text);
            if (parsed.error) throw new Error(parsed.error);
            return { mode: 'LIVE', status: parsed.result || 'SUCCESS' };
        } catch {
            if (text.includes('SUCCESS')) return { mode: 'LIVE', status: 'SUCCESS' };
            throw new Error(text.slice(0, 200));
        }
    }
};
