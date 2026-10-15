import useSWRNative from '@nandorojo/swr-react-native';
import { useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { createContext, useContext, useEffect, useState } from 'react';
import { KeyedMutator } from 'swr';
import { clearAllLocalData } from '@/db/client';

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
  );

  useEffect(() => {
    const hydrate = async () => {
      const [storedToken, storedUser] = await Promise.all([
        SecureStore.getItemAsync(TOKEN_KEY),
        readCachedUser(),
      ]);
      if (storedToken) {
        setToken(storedToken);
        setCachedUser(storedUser);
      }
      setIsHydrated(true);
    };
    hydrate();
  }, []);

  // Keep the offline copy in step with every server answer (for the next
  // launch — in this session `data` itself already takes precedence below).
  useEffect(() => {
    if (data === undefined) return;
    writeCachedUser(data);
  }, [data]);

  // data === null means the server rejected the token; otherwise fall back to
  // the cached profile while offline (or while the refresh is in flight).
  const user = data === null ? undefined : (data ?? cachedUser ?? undefined);

  const login = async (newToken: string, user: User) => {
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
