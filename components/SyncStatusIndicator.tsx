// components/SyncStatusIndicator.tsx
import React from 'react';
import { ActivityIndicator, Alert, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GeistText } from '@/components/GeistText';
import { useSyncStatus } from '@/hooks/useSyncStatus';
import { getDb } from '@/db/client';
import { getFailedOperations } from '@/sync/failedOperations';
import { maybeRunSyncCycle } from '@/hooks/useNetworkSync';

const ENTITY_LABELS: Record<string, string> = {
  house: 'Дом',
  organization: 'Организация',
  employee: 'Сотрудник',
};

export const SyncStatusIndicator: React.FC = () => {
  const status = useSyncStatus();

  const handlePress = async () => {
    if (status.failedCount > 0) {
      const db = await getDb();
      const failed = await getFailedOperations(db);
      const message = failed
        .map((f) => `${ENTITY_LABELS[f.type] ?? f.type}: ${f.lastError ?? 'неизвестная ошибка'}`)
        .join('\n');
      Alert.alert('Ошибки синхронизации', message || 'Нет деталей об ошибках');
      return;
    }
    await maybeRunSyncCycle();
  };

  if (status.state === 'syncing') {
    return (
      <View style={styles.badge}>
        <ActivityIndicator size="small" color="#52525B" />
      </View>
    );
  }

  if (!status.isOnline) {
    return (
      <TouchableOpacity style={styles.badge} onPress={handlePress} activeOpacity={0.7}>
        <Ionicons name="cloud-offline-outline" size={20} color="#71717A" />
      </TouchableOpacity>
    );
  }

  if (status.failedCount > 0) {
    return (
      <TouchableOpacity style={[styles.badge, styles.badgeError]} onPress={handlePress} activeOpacity={0.7}>
        <Ionicons name="warning-outline" size={16} color="#B91C1C" />
        <GeistText weight={600} style={styles.badgeErrorText}>
          {status.failedCount}
        </GeistText>
      </TouchableOpacity>
    );
  }

  if (status.pendingCount > 0) {
    return (
      <TouchableOpacity style={[styles.badge, styles.badgePending]} onPress={handlePress} activeOpacity={0.7}>
        <Ionicons name="sync-outline" size={16} color="#B45309" />
        <GeistText weight={600} style={styles.badgePendingText}>
          {status.pendingCount}
        </GeistText>
      </TouchableOpacity>
    );
  }

  return (
    <TouchableOpacity style={styles.badge} onPress={handlePress} activeOpacity={0.7}>
      <Ionicons name="checkmark-circle-outline" size={20} color="#16A34A" />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  badgePending: {
    backgroundColor: '#FEF3C7',
  },
  badgePendingText: {
    fontSize: 12,
    color: '#B45309',
  },
  badgeError: {
    backgroundColor: '#FEE2E2',
  },
  badgeErrorText: {
    fontSize: 12,
    color: '#B91C1C',
  },
});
