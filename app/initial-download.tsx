import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';

import { GeistText } from '@/components/GeistText';
import { routes } from '@/constants/roles';
import { useUser } from '@/context/currentUser';
import {
  createInitialDownloadDeps,
  runInitialDownload,
  type DownloadProgress,
} from '@/sync/initialDownload';

const STAGE_LABELS: Record<DownloadProgress['stage'], string> = {
  lookups: 'Справочники',
  organizations: 'Организации',
  houses: 'Дома',
};

export default function InitialDownloadScreen() {
  const { token } = useUser();
  const router = useRouter();
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const runIdRef = useRef(0);
  const isRunningRef = useRef(false);

  const start = useCallback(async () => {
    if (!token || isRunningRef.current) return;
    isRunningRef.current = true;
    const runId = ++runIdRef.current;
    setError(null);
    setProgress(null);

    try {
      const deps = await createInitialDownloadDeps(token);
      await runInitialDownload(deps, (nextProgress) => {
        if (runIdRef.current === runId) setProgress(nextProgress);
      });
      if (runIdRef.current === runId) {
        router.replace(routes.initial.fs);
      }
    } catch (err) {
      if (runIdRef.current === runId) {
        setError(
          err instanceof Error
            ? err.message
            : 'Не удалось загрузить данные. Проверьте подключение к интернету.',
        );
      }
    } finally {
      isRunningRef.current = false;
    }
  }, [token, router]);

  useEffect(() => {
    start();
    return () => {
      runIdRef.current++;
    };
  }, [start]);

  return (
    <View style={styles.container}>
      <GeistText weight={600} style={styles.title}>
        Загрузка данных
      </GeistText>

      {error ? (
        <>
          <GeistText style={styles.errorText}>{error}</GeistText>
          <TouchableOpacity style={styles.retryButton} onPress={start}>
            <GeistText weight={600} style={styles.retryButtonText}>
              Повторить
            </GeistText>
          </TouchableOpacity>
        </>
      ) : (
        <>
          <ActivityIndicator size="large" color="#007AFF" style={styles.spinner} />
          <GeistText style={styles.stageText}>
            {progress ? STAGE_LABELS[progress.stage] : 'Подготовка...'}
          </GeistText>
          {progress && progress.total > 0 && (
            <GeistText style={styles.countText}>
              {progress.completed} / {progress.total}
            </GeistText>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FAFAFA',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  title: {
    fontSize: 20,
    color: '#18181B',
    marginBottom: 24,
  },
  spinner: {
    marginBottom: 16,
  },
  stageText: {
    fontSize: 16,
    color: '#52525B',
  },
  countText: {
    fontSize: 14,
    color: '#71717A',
    marginTop: 4,
  },
  errorText: {
    fontSize: 14,
    color: '#FF3B30',
    textAlign: 'center',
    marginBottom: 16,
  },
  retryButton: {
    backgroundColor: '#007AFF',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
  },
  retryButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
  },
});
