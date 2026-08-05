import { resolveOpenableUri, OpenFileDeps } from './openFile';

function createDeps(overrides: Partial<OpenFileDeps> = {}): OpenFileDeps {
  return {
    getContentUriAsync: jest.fn().mockResolvedValue('content://fake/provider/900'),
    platformOS: 'android',
    ...overrides,
  };
}

describe('resolveOpenableUri', () => {
  it('converts a local file:// uri to content:// on Android', async () => {
    const deps = createDeps();

    const result = await resolveOpenableUri('file:///cache/house-files/900/photo.pdf', deps);

    expect(deps.getContentUriAsync).toHaveBeenCalledWith(
      'file:///cache/house-files/900/photo.pdf',
    );
    expect(result).toBe('content://fake/provider/900');
  });

  it('leaves a remote https:// uri untouched on Android', async () => {
    const deps = createDeps();

    const result = await resolveOpenableUri('https://ads.example.com/files/900', deps);

    expect(deps.getContentUriAsync).not.toHaveBeenCalled();
    expect(result).toBe('https://ads.example.com/files/900');
  });

  it('leaves a local file:// uri untouched on iOS', async () => {
    const deps = createDeps({ platformOS: 'ios' });

    const result = await resolveOpenableUri('file:///cache/house-files/900/photo.pdf', deps);

    expect(deps.getContentUriAsync).not.toHaveBeenCalled();
    expect(result).toBe('file:///cache/house-files/900/photo.pdf');
  });
});
