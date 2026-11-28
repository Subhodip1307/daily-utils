import { requireOptionalNativeModule } from 'expo';
import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library';
import { Platform } from 'react-native';
import { saveToGallery } from '../utils/media';

export type StatusItem = {
  uri: string; // file:// uri for showing
  path: string; // real path on the phone
  name: string;
  type: 'image' | 'video';
  modified: number;
};

type NativeFiles = {
  hasAllFilesAccess(): boolean;
  openAllFilesSettings(): boolean;
  listFiles(dirs: string[]): Promise<{ path: string; name: string; modified: number }[]>;
  copyToCache(path: string): Promise<string>;
};

const Native = requireOptionalNativeModule<NativeFiles>('YtDlp');

const ROOT = '/storage/emulated/0/';
const STATUS_DIRS = [
  'Android/media/com.whatsapp/WhatsApp/Media/.Statuses',
  'Android/media/com.whatsapp.w4b/WhatsApp Business/Media/.Statuses',
  'WhatsApp/Media/.Statuses', // old Android versions
  'WhatsApp Business/Media/.Statuses',
].map((d) => ROOT + d);

const IMAGE_RE = /\.(jpe?g|png|webp)$/i;
const VIDEO_RE = /\.(mp4|3gp|mkv|webm)$/i;

export function hasAccess(): boolean {
  return !!Native?.hasAllFilesAccess();
}

/** Android 11+: opens the "All files access" switch. Older: normal popup. */
export async function requestAccess() {
  if (!Native) throw new Error('This feature needs the full app build.');
  if (Number(Platform.Version) >= 30) Native.openAllFilesSettings();
  else await MediaLibrary.requestPermissionsAsync();
}

export async function listStatuses(): Promise<StatusItem[]> {
  if (!Native) return [];
  const files = await Native.listFiles(STATUS_DIRS);
  const items: StatusItem[] = [];

  for (const f of files) {
    const type = IMAGE_RE.test(f.name) ? 'image' : VIDEO_RE.test(f.name) ? 'video' : null;
    if (!type) continue;
    items.push({ uri: 'file://' + encodeURI(f.path), path: f.path, name: f.name, type, modified: f.modified });
  }
  return items.sort((a, b) => b.modified - a.modified); // newest first
}

export async function copyToCache(item: StatusItem): Promise<string> {
  if (!Native) throw new Error('This feature needs the full app build.');
  return 'file://' + (await Native.copyToCache(item.path));
}

export async function saveStatus(item: StatusItem) {
  const file = await copyToCache(item);
  try {
    await saveToGallery(file);
  } finally {
    FileSystem.deleteAsync(file, { idempotent: true }).catch(() => {});
  }
}