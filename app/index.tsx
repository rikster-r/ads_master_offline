import LoadingScreen from '@/components/LoadingScreen';
import { routes } from '@/constants/roles';
import { useUser } from '@/context/currentUser';
import { useAppInitialization } from '@/hooks/useAppInitialization';
import { useInitialDownloadStatus } from '@/hooks/useInitialDownloadStatus';
import { Redirect } from 'expo-router';

export default function Index() {
  const { isAppReady, appError, retry } = useAppInitialization();
  const { user, isLoading } = useUser();
  const { isComplete, isChecking } = useInitialDownloadStatus(Boolean(user));

  if (!isAppReady || isLoading) {
    return <LoadingScreen error={appError} onRetry={retry} />;
  }

  if (!user) {
    return <Redirect href={routes.login.fs} />;
  }

  if (isChecking) {
    return <LoadingScreen error={null} onRetry={() => {}} />;
  }

  if (!isComplete) {
    return <Redirect href="/initial-download" />;
  }

  return <Redirect href={routes.initial.fs} />;
}
