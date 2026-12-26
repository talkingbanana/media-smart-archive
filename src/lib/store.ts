import type { AiSettings, Folder, MediaItem } from './types';

// 메타데이터는 localStorage, 파일 본문(Blob)은 IndexedDB에 저장한다. 백엔드 없이 로컬에서 완결된다.
const ITEMS_KEY = 'mediaflow.items.v1';
const FOLDERS_KEY = 'mediaflow.folders.v1';
const SETTINGS_KEY = 'mediaflow.ai-settings.v1';

export const defaultSettings: AiSettings = {
  enabled: true,
  endpoint: 'https://api.openai.com/v1/chat/completions',
  model: 'gpt-4o-mini',
  apiKey: '',
};

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export const loadItems = () => load<MediaItem[]>(ITEMS_KEY, []);
export const saveItems = (items: MediaItem[]) => localStorage.setItem(ITEMS_KEY, JSON.stringify(items));
export const loadFolders = () => load<Folder[]>(FOLDERS_KEY, []);
export const saveFolders = (folders: Folder[]) => localStorage.setItem(FOLDERS_KEY, JSON.stringify(folders));
export const loadSettings = () => ({ ...defaultSettings, ...load<Partial<AiSettings>>(SETTINGS_KEY, {}) });
export const saveSettings = (s: AiSettings) => localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));

const DB_NAME = 'mediaflow-blobs';
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('blobs');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function putBlob(id: string, blob: Blob): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('blobs', 'readwrite');
    tx.objectStore('blobs').put(blob, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getBlobUrl(id: string): Promise<string | null> {
  const db = await openDb();
  const blob = await new Promise<Blob | undefined>((resolve, reject) => {
    const req = db.transaction('blobs').objectStore('blobs').get(id);
    req.onsuccess = () => resolve(req.result as Blob | undefined);
    req.onerror = () => reject(req.error);
  });
  return blob ? URL.createObjectURL(blob) : null;
}

export async function deleteBlob(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve) => {
    const tx = db.transaction('blobs', 'readwrite');
    tx.objectStore('blobs').delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
