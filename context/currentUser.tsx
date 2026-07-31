import { routes } from '@/constants/roles';
import { isUser } from '@/lib/roles';
import useSWRNative from '@nandorojo/swr-react-native';
import { useRouter } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useState } from 'react';
import { KeyedMutator } from 'swr';
import { registerPushToken, unregisterPushToken } from '@/lib/notifications';

interface UserContextType {
  user: User | undefined;
  token: string | null;
  login: (token: string, user: User) => Promise<void>;
  logout: () => Promise<void>;
  isLoading: boolean;
  error: unknown;
  mutate: KeyedMutator<User>;

  /*
  The shifts logic tracks work handled by the user across sessions. 
  While a shift is active, all request IDs handled during that shift are stored in currentShiftRequestIds. 
  When the shift ends, these IDs are merged into pastShiftsRequestIds to maintain a complete history, 
  and the current array is cleared. The shift’s active state is tracked with shiftActive and persisted in storage 
  so it survives app restarts. The logic ensures that IDs are never duplicated, 
  persists data to AsyncStorage for both current and past shifts, 
  and allows starting, ending, adding to current, or clearing all shift data for testing or debugging.
  */
  shiftActive: boolean;
  pastShiftsRequestIds: number[];
  currentShiftRequestIds: number[];
  endShift: () => Promise<void>;
  startShift: () => Promise<void>;
  addToCurrentShift: (requestId: number) => void;
  clearAllShiftStorage: () => void;
}

const TOKEN_KEY = 'authToken';
const SHIFT_KEY = 'shiftActive';
const PAST_SHIFTS_REQUEST_IDS_KEY = 'pastShiftsRequestIds';
const CURRENT_SHIFT_REQUEST_IDS_KEY = 'currentShiftsRequestIds';
const UserContext = createContext<UserContextType | null>(null);

type ProviderProps = {
  children: React.ReactNode;
};

const fetcher = async (url: string, token: string) => {
  if (!token) return undefined;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) return undefined;
  return res.json();
};

export const UserProvider = ({ children }: ProviderProps) => {
  const [token, setToken] = useState<string | null>(null);
  const [shiftActive, setShiftActive] = useState(true);
  const [pastShiftsRequestIds, setPastShiftsRequestIds] = useState<number[]>(
    [],
  );
  const [currentShiftRequestIds, setCurrentShiftsRequestIds] = useState<
    number[]
  >([]);

  const router = useRouter();

  const shouldFetch = token && process.env.EXPO_PUBLIC_API_URL;

  const {
    data: user,
    error,
    mutate: mutateUser,
    isLoading,
  } = useSWRNative<User>(
    shouldFetch
      ? [`${process.env.EXPO_PUBLIC_API_URL}/auth/profile`, token]
      : null,
    ([url, token]) => fetcher(url, token),
  );

  useEffect(() => {
    const loadToken = async () => {
      const storedToken = await SecureStore.getItemAsync(TOKEN_KEY);
      if (storedToken) {
        setToken(storedToken);
      }

      const storedShift = await AsyncStorage.getItem(SHIFT_KEY);
      setShiftActive(storedShift !== 'false');

      const storedPastIds = await AsyncStorage.getItem(
        PAST_SHIFTS_REQUEST_IDS_KEY,
      );
      setPastShiftsRequestIds(storedPastIds ? JSON.parse(storedPastIds) : []);

      const storedCurrentIds = await AsyncStorage.getItem(
        CURRENT_SHIFT_REQUEST_IDS_KEY,
      );
      setCurrentShiftsRequestIds(
        storedCurrentIds ? JSON.parse(storedCurrentIds) : [],
      );
    };
    loadToken();
  }, []);

  const login = async (newToken: string, user: User) => {
    await SecureStore.setItemAsync(TOKEN_KEY, newToken);
    await AsyncStorage.setItem(SHIFT_KEY, 'true');
    setToken(newToken);
    setShiftActive(true);
    setPastShiftsRequestIds([]);
    mutateUser(user);

    registerPushToken(newToken, user.id);

    router.replace(
      !isUser(user) ? routes.adminInitial.fs : routes.userInitial.fs,
    );
  };

  const logout = async () => {
    if (token) {
      await unregisterPushToken(token);
    }

    await SecureStore.deleteItemAsync(TOKEN_KEY);
    await AsyncStorage.setItem(SHIFT_KEY, 'false');
    setToken(null);
    setShiftActive(false);
    mutateUser(undefined, false);

    router.replace('/(auth)/login');
  };

  const endShift = async () => {
    commitCurrentToShiftsHistory();

    await AsyncStorage.setItem(SHIFT_KEY, 'false');
    setShiftActive(false);
  };

  const startShift = async () => {
    await AsyncStorage.setItem(SHIFT_KEY, 'true');
    setShiftActive(true);
  };

  const commitCurrentToShiftsHistory = async () => {
    const merged = [
      ...new Set([...pastShiftsRequestIds, ...currentShiftRequestIds]),
    ];

    // update state
    setPastShiftsRequestIds(merged);
    setCurrentShiftsRequestIds([]);

    // persist
    await Promise.all([
      AsyncStorage.setItem(PAST_SHIFTS_REQUEST_IDS_KEY, JSON.stringify(merged)),
      AsyncStorage.removeItem(CURRENT_SHIFT_REQUEST_IDS_KEY),
    ]);
  };

  const addToCurrentShift = async (requestId: number) => {
    setCurrentShiftsRequestIds((prev) => {
      // prevent duplicates
      if (prev.includes(requestId)) return prev;

      const updated = [...prev, requestId];

      // persist
      AsyncStorage.setItem(
        CURRENT_SHIFT_REQUEST_IDS_KEY,
        JSON.stringify(updated),
      );

      return updated;
    });
  };

  // for testing
  const clearAllShiftStorage = async () => {
    // clear AsyncStorage
    await Promise.all([
      AsyncStorage.removeItem(CURRENT_SHIFT_REQUEST_IDS_KEY),
      AsyncStorage.removeItem(PAST_SHIFTS_REQUEST_IDS_KEY),
    ]);

    // clear React state
    setCurrentShiftsRequestIds([]);
    setPastShiftsRequestIds([]);
  };

  return (
    <UserContext.Provider
      value={{
        user,
        token,
        login,
        logout,
        shiftActive,
        pastShiftsRequestIds,
        currentShiftRequestIds,
        endShift,
        startShift,
        addToCurrentShift,
        clearAllShiftStorage,
        isLoading,
        error,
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
