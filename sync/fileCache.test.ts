import { cleanupStaleFiles, ensureFileCached, FileCacheDeps } from './fileCache';

function createDeps(overrides: Partial<FileCacheDeps> = {}) {
  return {
    fileExists: jest.fn().mockReturnValue(false),
    downloadFile: jest.fn().mockResolvedValue('file:///cache/house-files/900/photo.jpg'),
    setFileLocalPath: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('ensureFileCached', () => {
  it('returns the existing local_path without downloading when the cached file still exists on disk', async () => {
    const deps = createDeps({ fileExists: jest.fn().mockReturnValue(true) });

    const result = await ensureFileCached(
      900,
      'https://ads.example.com/files/900',
      'file:///cache/house-files/900/photo.jpg',
      deps,
    );

    expect(result).toBe('file:///cache/house-files/900/photo.jpg');
    expect(deps.downloadFile).not.toHaveBeenCalled();
  });

  it('downloads and persists local_path when there is no cached copy yet', async () => {
    const deps = createDeps();

    const result = await ensureFileCached(900, 'https://ads.example.com/files/900', null, deps);

    expect(deps.downloadFile).toHaveBeenCalledWith(900, 'https://ads.example.com/files/900');
    expect(deps.setFileLocalPath).toHaveBeenCalledWith(900, 'file:///cache/house-files/900/photo.jpg');
    expect(result).toBe('file:///cache/house-files/900/photo.jpg');
  });

  it('re-downloads when local_path is set but the file no longer exists on disk (e.g. cache was cleared externally)', async () => {
    const deps = createDeps({ fileExists: jest.fn().mockReturnValue(false) });

    await ensureFileCached(900, 'https://ads.example.com/files/900', 'file:///cache/stale.jpg', deps);

    expect(deps.downloadFile).toHaveBeenCalled();
  });

  it('falls back to the remote URL without throwing when the download fails', async () => {
    const deps = createDeps({ downloadFile: jest.fn().mockRejectedValue(new Error('network down')) });

    const result = await ensureFileCached(900, 'https://ads.example.com/files/900', null, deps);

    expect(result).toBe('https://ads.example.com/files/900');
    expect(deps.setFileLocalPath).not.toHaveBeenCalled();
  });

  it('falls back to the remote URL without throwing when persisting local_path fails', async () => {
    const deps = createDeps({ setFileLocalPath: jest.fn().mockRejectedValue(new Error('db closed')) });

    const result = await ensureFileCached(900, 'https://ads.example.com/files/900', null, deps);

    expect(result).toBe('https://ads.example.com/files/900');
  });
});

describe('cleanupStaleFiles', () => {
  it('deletes every path in the list', async () => {
    const deleteFile = jest.fn();

    await cleanupStaleFiles(['file:///a.jpg', 'file:///b.jpg'], deleteFile);

    expect(deleteFile).toHaveBeenCalledWith('file:///a.jpg');
    expect(deleteFile).toHaveBeenCalledWith('file:///b.jpg');
  });

  it('does not throw, and still processes the remaining paths, when one deletion fails', async () => {
    const deleteFile = jest
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('permission denied');
      })
      .mockImplementationOnce(() => {});

    await expect(cleanupStaleFiles(['file:///a.jpg', 'file:///b.jpg'], deleteFile)).resolves.toBeUndefined();

    expect(deleteFile).toHaveBeenCalledTimes(2);
  });

  it('does nothing for an empty list', async () => {
    const deleteFile = jest.fn();

    await cleanupStaleFiles([], deleteFile);

    expect(deleteFile).not.toHaveBeenCalled();
  });
});
