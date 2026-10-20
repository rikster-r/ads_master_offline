// components/SyncStatusIndicator.tsx
import React from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GeistText } from '@/components/GeistText';
import { useRouter } from 'expo-router';
import { useSyncStatus } from '@/hooks/useSyncStatus';
import { maybeRunSyncCycle } from '@/hooks/useNetworkSync';

// Rendered as a floating action button (see app/(tabs)/_layout.tsx, which
// positions it) rather than an inline header badge, so every state renders
// at a fixed 52x52 circle — pending/failed counts become a small corner
// badge instead of inline text, since there's no room for a growing pill.
export const SyncStatusIndicator: React.FC = () => {
  const status = useSyncStatus();
  const router = useRouter();

  const handlePress = async () => {
    if (status.failedCount > 0) {
      router.push('/sync-issues');
      return;
    }
    await maybeRunSyncCycle('manual');
  };

  if (status.state === 'syncing') {
    return (
      <View style={styles.fab}>
        <ActivityIndicator size="small" color="#FFFFFF" />
      </View>
    );
  }

  if (!status.isOnline) {
    return (
      <TouchableOpacity style={styles.fab} onPress={handlePress} activeOpacity={0.7}>
        <Ionicons name="cloud-offline-outline" size={22} color="#FFFFFF" />
      </TouchableOpacity>
    );
  }

  if (status.failedCount > 0) {
    return (
      <TouchableOpacity style={styles.fab} onPress={handlePress} activeOpacity={0.7}>
        <Ionicons name="warning-outline" size={22} color="#FFFFFF" />
        <View style={[styles.countBadge, styles.countBadgeError]}>
          <GeistText weight={600} style={styles.countBadgeText}>
            {status.failedCount}
          </GeistText>
        </View>
      </TouchableOpacity>
    );
  }

  if (status.pendingCount > 0) {
    return (
      <TouchableOpacity style={styles.fab} onPress={handlePress} activeOpacity={0.7}>
        <Ionicons name="sync-outline" size={22} color="#FFFFFF" />
        <View style={[styles.countBadge, styles.countBadgePending]}>
          <GeistText weight={600} style={styles.countBadgeText}>
            {status.pendingCount}
          </GeistText>
        </View>
      </TouchableOpacity>
    );
  }

  return (
    <TouchableOpacity style={styles.fab} onPress={handlePress} activeOpacity={0.7}>
      <Ionicons name="checkmark-circle-outline" size={24} color="#FFFFFF" />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  fab: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#18181B',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 4,
  },
  countBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#18181B',
  },
  countBadgeError: {
    backgroundColor: '#EF4444',
  },
  countBadgePending: {
    backgroundColor: '#F59E0B',
  },
  countBadgeText: {
    fontSize: 10,
    color: '#FFFFFF',
  },
});
