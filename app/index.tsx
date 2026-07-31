import LoadingScreen from '@/components/LoadingScreen';
import { routes } from '@/constants/roles';
import { useUser } from '@/context/currentUser';
import { useAppInitialization } from '@/hooks/useAppInitialization';
import { isUser } from '@/lib/roles';
import { Redirect } from 'expo-router';

export default function Index() {
  const { isAppReady, appError, retry } = useAppInitialization();
  const { user, isLoading } = useUser();

  if (!isAppReady || isLoading) {
    return <LoadingScreen error={appError} onRetry={retry} />;
  }

  if (!user) {
    return <Redirect href={routes.login.fs} />;
  }

  return (
    <Redirect
      href={!isUser(user) ? routes.adminInitial.fs : routes.userInitial.fs}
    />
  );
}
