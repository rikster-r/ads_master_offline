import { getDb } from '@/db/client';
import { createHousesRepository } from '@/db/repositories/housesRepository';
import { realDownloadFile, realFileExists, type FileCacheDeps } from './fileCache';

// Kept out of sync/fileCache.ts to avoid a require cycle — see the note there.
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
