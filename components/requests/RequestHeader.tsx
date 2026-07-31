import React from 'react';
import { View, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GeistText } from '@/components/GeistText';
import { router } from 'expo-router';
import { isUser } from '@/lib/roles';
import { useUser } from '@/context/currentUser';
import { statusConfig } from '@/constants/requests';

interface RequestHeaderProps {
  request: {
    id: string | number;
    status: string;
    paid?: boolean;
  };
  nextStatusLabel: string | null;
  onStatusChange?: () => void;
  isActionBlocked?: boolean;
}

const RequestHeader: React.FC<RequestHeaderProps> = ({
  request,
  nextStatusLabel,
  onStatusChange,
  isActionBlocked,
}) => {
  const { user } = useUser();

  if (!user) return;

  const statusData = statusConfig[request.status];

  return (
    <View style={styles.header}>
      <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
        <Ionicons name="chevron-back" size={20} color="#09090B" />
      </TouchableOpacity>
      <View style={styles.headerContent}>
        <GeistText weight={700} style={styles.headerTitle}>
          Заявка #{request.id}
        </GeistText>

        {!isUser(user) && statusData && (
          <View
            style={[
              styles.statusBadge,
              {
                backgroundColor: statusData.backgroundColor,
                borderColor: statusData.borderColor,
              },
            ]}
          >
            <GeistText
              weight={600}
              style={[styles.statusBadgeText, { color: statusData.color }]}
            >
              {statusData.label}
            </GeistText>
          </View>
        )}

        {!isActionBlocked && isUser(user) && (
          <TouchableOpacity
            onPress={onStatusChange}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={styles.actionButton}
            activeOpacity={0.7}
          >
            <GeistText weight={600} style={[styles.actionButtonText]}>
              {nextStatusLabel}
            </GeistText>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  header: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 24,
    paddingTop: 48,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#EAECF0',
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 16,
    lineHeight: 22,
    color: '#09090B',
  },
  actionButton: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  actionButtonText: {
    fontSize: 13,
    color: '#1F5EDB',
  },
  backButton: {
    marginRight: 6,
    padding: 6,
  },
  headerContent: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  statusBadgeText: {
    fontSize: 13,
  },
});

export default RequestHeader;
