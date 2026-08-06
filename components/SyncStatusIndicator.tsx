// components/SyncStatusIndicator.tsx
import React from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GeistText } from '@/components/GeistText';
import { useRouter } from 'expo-router';
import { useSyncStatus } from '@/hooks/useSyncStatus';
import { maybeRunSyncCycle } from '@/hooks/useNetworkSync';

export const SyncStatusIndicator: React.FC = () => {
  const status = useSyncStatus();
  const router = useRouter();

  const handlePress = async () => {
    if (status.failedCount > 0) {
      router.push('/sync-issues');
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
