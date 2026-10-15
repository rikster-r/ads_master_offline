import useSWRNative from '@nandorojo/swr-react-native';
import { useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { createContext, useContext, useEffect, useState } from 'react';
import { KeyedMutator } from 'swr';
import { clearAllLocalData, getDb } from '@/db/client';
import { createSyncMetaRepository } from '@/db/repositories/syncMetaRepository';
import { refreshCounts } from '@/sync/syncStatus';

interface UserContextType {
  user: User | undefined;
  token: string | null;
  login: (token: string, user: User) => Promise<void>;
  logout: () => Promise<void>;
  isLoading: boolean;
  error: unknown;
  mutate: KeyedMutator<User | null>;
}

const TOKEN_KEY = 'authToken';
// Last successfully fetched profile. The app must start without network, so
// the profile request below only refreshes this copy — it never blocks
// startup when the server is unreachable.
const USER_CACHE_KEY = 'cachedUser';
const PROFILE_TIMEOUT_MS = 15000;
const DATA_OWNER_KEY = 'data_owner_user_id';

const UserContext = createContext<UserContextType | null>(null);

type ProviderProps = {
  children: React.ReactNode;
};

// null — the server rejected the token (go to login); throws on network
// failures and other server errors, so the cached profile stays in use.
const fetcher = async (url: string, token: string): Promise<User | null> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PROFILE_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      signal: controller.signal,
    });
    if (res.status === 401 || res.status === 403) return null;
    if (!res.ok) throw new Error(`Profile request failed: ${res.status}`);
    return res.json();
  } finally {
    clearTimeout(timeout);
  }
};

async function readCachedUser(): Promise<User | null> {
  try {
    const raw = await SecureStore.getItemAsync(USER_CACHE_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

async function writeCachedUser(user: User | null): Promise<void> {
  try {
    if (user) {
      await SecureStore.setItemAsync(USER_CACHE_KEY, JSON.stringify(user));
    } else {
      await SecureStore.deleteItemAsync(USER_CACHE_KEY);
    }
  } catch (error) {
    console.error('Failed to update cached user profile:', error);
  }
}

// Local data (houses, queued edits, initial-download flag) belongs to the user
// who downloaded it. A session can end without logout() — the server
// rejecting the token — so the wipe a different user needs happens here, on
// their sign-in, rather than relying on the previous user having logged out.
async function claimLocalDataFor(user: User): Promise<void> {
  const db = await getDb();
  const syncMeta = createSyncMetaRepository(db);
  const owner = await syncMeta.get(DATA_OWNER_KEY);
  if (owner !== null && owner !== String(user.id)) {
    await clearAllLocalData();
    await refreshCounts(db);
  }
  // Set after any wipe — clearAllLocalData clears sync_meta too.
  await syncMeta.set(DATA_OWNER_KEY, String(user.id));
}

// Installs that signed in before the owner was tracked have local data with
// no recorded owner — it belongs to whoever this verified session is.
async function adoptUnownedLocalData(user: User): Promise<void> {
  const syncMeta = createSyncMetaRepository(await getDb());
  if ((await syncMeta.get(DATA_OWNER_KEY)) === null) {
    await syncMeta.set(DATA_OWNER_KEY, String(user.id));
  }
}

async function refreshSyncCounts(): Promise<void> {
  try {
    await refreshCounts(await getDb());
  } catch (error) {
    console.error('Failed to refresh sync counts:', error);
  }
}

export const UserProvider = ({ children }: ProviderProps) => {
  const [token, setToken] = useState<string | null>(null);
  const [cachedUser, setCachedUser] = useState<User | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);

  const router = useRouter();

  const shouldFetch = isHydrated && token && process.env.EXPO_PUBLIC_API_URL;

  const {
    data,
    error,
    mutate: mutateUser,
    isLoading: isFetching,
  } = useSWRNative<User | null>(
    shouldFetch
      ? [`${process.env.EXPO_PUBLIC_API_URL}/auth/profile`, token]
      : null,
    ([url, token]: [string, string]) => fetcher(url, token),
    {
      onSuccess: (profile) => {
        // Keep the offline copy in step with every server answer (for the
        // next launch — in this session `data` itself takes precedence).
        writeCachedUser(profile);
        if (profile) {
          adoptUnownedLocalData(profile).catch((error) =>
            console.error('Failed to record local data owner:', error),
          );
        }
        if (profile === null) {
          // The server rejected the token: forget it, so sync stops using it
          // and the next (possibly offline) launch goes straight to login.
          // Local data and queued edits are kept on purpose — the same user
          // signing back in gets them pushed with the new token; a different
          // user gets a clean slate (see claimLocalDataFor in login).
          SecureStore.deleteItemAsync(TOKEN_KEY).catch((error) =>
            console.error('Failed to delete rejected token:', error),
          );
          setCachedUser(null);
          setToken(null);
        }
      },
    },
  );

  useEffect(() => {
    const hydrate = async () => {
      try {
        const [storedToken, storedUser] = await Promise.all([
          SecureStore.getItemAsync(TOKEN_KEY),
          readCachedUser(),
        ]);
        if (storedToken) {
          setToken(storedToken);
          setCachedUser(storedUser);
        }
      } catch (error) {
        // An unreadable keystore (e.g. a key invalidated after a backup
        // restore on Android) must land on the login screen, not leave the
        // app stuck on the splash screen with isHydrated never set.
        console.error('Failed to read stored credentials:', error);
      } finally {
        setIsHydrated(true);
      }
    };
    hydrate();
  }, []);

  // data === null means the server rejected the token; otherwise fall back to
  // the cached profile while offline (or while the refresh is in flight).
  const user = data === null ? undefined : (data ?? cachedUser ?? undefined);

  const login = async (newToken: string, user: User) => {
    await claimLocalDataFor(user);
    await SecureStore.setItemAsync(TOKEN_KEY, newToken);
    await writeCachedUser(user);
    setCachedUser(user);
    setToken(newToken);
    mutateUser(user);

    router.replace('/');
  };

  const logout = async () => {
    try {
      await clearAllLocalData();
    } catch (error) {
      // A failed local-data wipe must not trap the user in a logged-in
      // state they're actively trying to leave — the token clear and
      // navigation below still have to happen regardless.
      console.error('Failed to clear local data on logout:', error);
    }
    await refreshSyncCounts();

    await SecureStore.deleteItemAsync(TOKEN_KEY);
    await writeCachedUser(null);
    setCachedUser(null);
    setToken(null);
    mutateUser(undefined, false);

    router.replace('/(auth)/login');
  };

  return (
    <UserContext.Provider
      value={{
        user,
        token,
        login,
        logout,
        isLoading: !isHydrated || (isFetching && !user),
        // A failed refresh only matters when there's no cached profile to
        // fall back on.
        error: user ? undefined : error,
        mutate: mutateUser,
      }}
    >
      {children}
    </UserContext.Provider>
  );
};

export const useUser = () => {
  const context = useContext(UserContext);
  if (!context) {
    throw new Error('useUser must be used within a UserProvider');
  }
  return context;
};
