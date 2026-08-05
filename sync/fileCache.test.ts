import {
  cleanupStaleFiles,
  ensureFileCached,
  createLiveFileCacheDeps,
  FileCacheDeps,
} from './fileCache';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const mockExpoFileSystem = require('expo-file-system') as {
  __mockCreatedPaths: Set<string>;
  __mockSetForceStaleExists: (value: boolean) => void;
  File: { downloadFileAsync: jest.Mock };
};

jest.mock('@/db/client', () => ({ getDb: jest.fn().mockResolvedValue({}) }));
jest.mock('@/db/repositories/housesRepository', () => ({
  createHousesRepository: jest.fn().mockReturnValue({ setFileLocalPath: jest.fn() }),
}));

// Defined entirely inside the factory (not referencing outer declarations)
// so it's fully self-contained regardless of when jest.mock's hoisting
// causes it to run relative to this file's own top-level statements. State
// is exposed back out via extra `__mock*`-prefixed exports the test body
// reads/mutates through the same mocked module.
//
// A directory/file "exists" only once .create() has actually run for that
// uri. __mockSetForceStaleExists simulates realDownloadFile's own
// `if (!x.exists) x.create()` guard seeing a false negative — whatever the
// real-device cause (a prior app run, a race, a filesystem-state quirk), the
// guard's job is to make .create() itself tolerate that mismatch rather than
// throw "already exists".
jest.mock('expo-file-system', () => {
  const createdPaths = new Set<string>();
  let forceStaleExists = false;

  class MockDirectory {
    uri: string;
    constructor(...parts: Array<string | { uri: string }>) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
    }
    get exists() {
      return !forceStaleExists && createdPaths.has(this.uri);
    }
    create(options?: { idempotent?: boolean }) {
      if (createdPaths.has(this.uri) && !options?.idempotent) {
        throw new Error(`Directory already exists: ${this.uri}`);
      }
      createdPaths.add(this.uri);
    }
  }

  class MockFile {
    uri: string;
    constructor(...parts: Array<string | { uri: string }>) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
    }
    static downloadFileAsync = jest
      .fn()
      .mockImplementation(async (_remoteUrl: string, dir: MockDirectory) => {
        return new MockFile(dir, 'downloaded');
      });
  }

  return {
    Directory: MockDirectory,
    File: MockFile,
    Paths: { document: 'file:///fake/document' },
    __mockCreatedPaths: createdPaths,
    __mockSetForceStaleExists: (value: boolean) => {
      forceStaleExists = value;
    },
  };
});

function createDeps(overrides: Partial<FileCacheDeps> = {}) {
  return {
    fileExists: jest.fn().mockReturnValue(false),
    downloadFile: jest.fn().mockResolvedValue('file:///cache/house-files/900/photo.jpg'),
    setFileLocalPath: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe("createLiveFileCacheDeps's real downloadFile", () => {
  beforeEach(() => {
    mockExpoFileSystem.__mockCreatedPaths.clear();
    mockExpoFileSystem.__mockSetForceStaleExists(false);
    mockExpoFileSystem.File.downloadFileAsync.mockClear();
  });

  it('does not throw when the target directory already exists but its own .exists check reports otherwise', async () => {
    // Pre-seed both directories as already created on "disk", then force
    // the .exists getter to (falsely) report they don't — reproducing
    // whatever real-device condition makes create() run against a target
    // that's actually already there. Without idempotent:true on
    // Directory.create(), this throws "already exists" instead of
    // proceeding to download — which surfaces to the user as
    // ensureFileCached's "falling back to remote URL... downloadFileAsync
    // has been rejected" (the create() failure happens before
    // downloadFileAsync is ever reached, but ensureFileCached's catch
    // block only reports the outermost await it was watching).
    mockExpoFileSystem.__mockCreatedPaths.add('file:///fake/document/house-files');
    mockExpoFileSystem.__mockCreatedPaths.add('file:///fake/document/house-files/900');
    mockExpoFileSystem.__mockSetForceStaleExists(true);

    const deps = await createLiveFileCacheDeps();

    await expect(
      deps.downloadFile(900, 'https://ads.example.com/files/900'),
    ).resolves.toBeDefined();
    expect(mockExpoFileSystem.File.downloadFileAsync).toHaveBeenCalledTimes(1);
  });
});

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
