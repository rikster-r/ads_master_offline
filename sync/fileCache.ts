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
    // Intentionally accepted edge case: if downloadFile succeeds but
    // setFileLocalPath then fails, the just-downloaded file is orphaned on
    // disk (never cleaned up here). This is rare — it requires the DB write
    // to fail immediately after a successful download — and this function's
    // whole design principle is "never block the UI on cache failure, always
    // fall back to the remote URL." Any orphaned file from this narrow
    // window is left for a future cleanup pass rather than handled inline.
    console.error('ensureFileCached: falling back to remote URL for file', fileServerId, error);
    return remoteUrl;
  }
}

export async function cleanupStaleFiles(
  paths: string[],
  deleteFile: (localPath: string) => void = realDeleteFile,
): Promise<void> {
  for (const path of paths) {
    try {
      deleteFile(path);
    } catch (error) {
      console.error('cleanupStaleFiles: failed to delete', path, error);
    }
  }
}

function realFileExists(localPath: string): boolean {
  return new File(localPath).exists;
}

function realDeleteFile(localPath: string): void {
  new File(localPath).delete();
}

async function realDownloadFile(fileServerId: number, remoteUrl: string): Promise<string> {
  // idempotent: true on both create() calls below — without it,
  // Directory.create() throws if the target already exists (silently
  // accepted only when idempotent is set; see expo-file-system's
  // DirectoryCreateOptions), and the `if (!x.exists)` guard is only as
  // reliable as that .exists check. A stale/false-negative .exists read for
  // any reason (this app already runs several ensureFileCached calls
  // concurrently per house — see ViewFiles.tsx's openImageGallery — plus
  // whatever native-level state the read may not fully capture) turns into
  // create() throwing here, which is indistinguishable on the caller's end
  // from downloadFileAsync itself rejecting: ensureFileCached's catch block
  // wraps this whole function and reports it as "falling back to remote
  // URL... downloadFileAsync has been rejected" regardless of which call
  // inside actually failed. downloadFileAsync already had idempotent: true;
  // this brings the two Directory.create() calls above it up to the same
  // standard.
  const root = new Directory(Paths.document, CACHE_ROOT);
  if (!root.exists) root.create({ idempotent: true });
  const dir = new Directory(root, String(fileServerId));
  if (!dir.exists) dir.create({ idempotent: true });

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
