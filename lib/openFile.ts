import { Platform } from 'react-native';
import { getContentUriAsync } from 'expo-file-system/legacy';

export interface OpenFileDeps {
  getContentUriAsync: (fileUri: string) => Promise<string>;
  platformOS: typeof Platform.OS;
}

// Android refuses to hand a bare file:// URI to another app via an Intent
// (StrictMode's FileUriExposedException) — Linking.openURL rejects with
// "Couldn't open URL file://..." for exactly this. A locally cached file
// has to be converted to a content:// URI (via expo-file-system's own
// FileProvider) before it can be opened this way. Remote (http/https) URIs
// and iOS don't hit this restriction, so they pass through unchanged.
// getContentUriAsync has no equivalent in the new File/Directory API (see
// expo-file-system's legacyWarnings.d.ts — the top-level export just throws
// "import this from expo-file-system/legacy"), so this is a deliberate,
// narrow import from the legacy module for this one piece of interop, not a
// reversion to the legacy API generally.
export async function resolveOpenableUri(
  uri: string,
  deps: OpenFileDeps = { getContentUriAsync, platformOS: Platform.OS },
): Promise<string> {
  if (deps.platformOS === 'android' && uri.startsWith('file://')) {
    return deps.getContentUriAsync(uri);
  }
  return uri;
}
