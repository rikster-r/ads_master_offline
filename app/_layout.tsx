import { routes } from '@/constants/roles';
import { UserProvider, useUser } from '@/context/currentUser';
import { useAppInitialization } from '@/hooks/useAppInitialization';
import { isUser } from '@/lib/roles';
import { LocationTrackingProvider } from '@/components/LocationTrackingProvider';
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
  const target = !user
    ? routes.login
    : !isUser(user)
      ? routes.adminInitial
      : routes.userInitial;

  useEffect(() => {
    NavigationBar.setButtonStyleAsync('dark');
  }, [pathname]);

  // Hide splash screen when on the correct screen
  useEffect(() => {
    if (!isAppReady || appError) return;

    if (pathname === target.public) {
      SplashScreen.hideAsync();
    }
  }, [pathname, isAppReady, user, appError, target]);

  return (
    <>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false }} initialRouteName="index">
        <Stack.Screen name="index" />
        <Stack.Screen name="userRequests" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="(auth)" />
        <Stack.Screen
          name="(modals)/ImageViewer"
          options={{
            presentation: 'transparentModal', // or "modal"
            animation: 'fade',
          }}
        />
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
            <LocationTrackingProvider>
              <AppContent />
            </LocationTrackingProvider>
          </UserProvider>
        </BottomSheetModalProvider>
      </GestureHandlerRootView>
    </KeyboardProvider>
  );
}
