import { routes } from '@/constants/roles';
import { UserProvider, useUser } from '@/context/currentUser';
import { useAppInitialization } from '@/hooks/useAppInitialization';
import { useNetworkSync } from '@/hooks/useNetworkSync';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import * as NavigationBar from 'expo-navigation-bar';
import { Stack, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';

SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({
  duration: 400,
  fade: true,
});

function AppContent() {
  const pathname = usePathname();
  const { isAppReady, appError } = useAppInitialization();
  const { user } = useUser();
  const target = !user ? routes.login : routes.initial;

  // App-wide, mounted once regardless of which screen (login,
  // initial-download, tabs) is currently active. Safe unconditionally: the
  // hook's own effect no-ops on the offline path, and both pushQueue() and
  // the pending_operations query it's gated behind are inert before login/
  // initial-download completes — pushQueue() bails out without a stored
  // authToken, and no writes can have been queued yet since the screens that
  // call queueOperation (Task 14) aren't reachable until the routing gate in
  // app/index.tsx (useInitialDownloadStatus) has passed.
  useNetworkSync();

  useEffect(() => {
    NavigationBar.setStyle('dark');
  }, [pathname]);

  // Hide splash screen when on the correct screen — or when there's an error
  // to show (app/index.tsx renders it), otherwise the splash would cover the
  // error screen and its retry button forever.
  useEffect(() => {
    if (appError) {
      SplashScreen.hideAsync();
      return;
    }
    if (!isAppReady) return;

    if (pathname === target.public || pathname === '/initial-download') {
      SplashScreen.hideAsync();
    }
  }, [pathname, isAppReady, user, appError, target]);

  return (
    <>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false }} initialRouteName="index">
        <Stack.Screen name="index" />
        <Stack.Screen name="initial-download" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="(auth)" />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <KeyboardProvider>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <BottomSheetModalProvider>
          <UserProvider>
            <AppContent />
          </UserProvider>
        </BottomSheetModalProvider>
      </GestureHandlerRootView>
    </KeyboardProvider>
  );
}
