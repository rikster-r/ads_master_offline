import { Directory, File, Paths } from 'expo-file-system';
import { getDb } from '@/db/client';
import { createHousesRepository } from '@/db/repositories/housesRepository';

const CACHE_ROOT = 'house-files';

export interface FileCacheDeps {
  fileExists: (localPath: string) => boolean;
  downloadFile: (fileServerId: number, remoteUrl: string) => Promise<string>;
  setFileLocalPath: (fileServerId: number, localPath: string) => Promise<void>;
}

export async function ensureFileCached(
  fileServerId: number,
  remoteUrl: string,
  currentLocalPath: string | null,
  deps: FileCacheDeps,
): Promise<string> {
  if (currentLocalPath && deps.fileExists(currentLocalPath)) {
    return currentLocalPath;
  }

  try {
    const localPath = await deps.downloadFile(fileServerId, remoteUrl);
    await deps.setFileLocalPath(fileServerId, localPath);
    return localPath;
  } catch (error) {
    console.error('ensureFileCached: falling back to remote URL for file', fileServerId, error);
    return remoteUrl;
  }
}

function realFileExists(localPath: string): boolean {
  return new File(localPath).exists;
}

async function realDownloadFile(fileServerId: number, remoteUrl: string): Promise<string> {
  const root = new Directory(Paths.document, CACHE_ROOT);
  if (!root.exists) root.create();
  const dir = new Directory(root, String(fileServerId));
  if (!dir.exists) dir.create();

  const downloaded = await File.downloadFileAsync(remoteUrl, dir, { idempotent: true });
  return downloaded.uri;
}

export async function createLiveFileCacheDeps(): Promise<FileCacheDeps> {
  const db = await getDb();
  const housesRepo = createHousesRepository(db);
  return {
    fileExists: realFileExists,
    downloadFile: realDownloadFile,
    setFileLocalPath: (fileServerId, localPath) =>
      housesRepo.setFileLocalPath(fileServerId, localPath),
  };
}
