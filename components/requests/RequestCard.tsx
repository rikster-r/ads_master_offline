import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { GeistText } from '@/components/GeistText';
import {
  activeExecutionStatuses,
  priorityColors,
  statusConfig,
} from '@/constants/requests';
import { getFullHouseAddress } from '@/lib/houses';
import { useUser } from '@/context/currentUser';
import { isUser as checkIfUser } from '@/lib/roles';

interface RequestCardProps {
  request: Request;
  onPress?: (requestId: string) => void;
  showStatus?: boolean;
}

export const RequestCard: React.FC<RequestCardProps> = ({
  request,
  onPress,
  showStatus = false,
}) => {
  const { user } = useUser();
  const isUser = !!user && checkIfUser(user);
  const isActiveExecution =
    isUser && activeExecutionStatuses.includes(request.status);
  const statusData = statusConfig[request.status];
  const address = request.house
    ? getFullHouseAddress(request)
    : 'Адрес не указан';
  const customer = request.customer || request.applicant || null;
  const problem = (typeof request.problem === 'object' ? request.problem?.name : request.problem) || request.problem_customer || null;

  const priority = request.priority
    ? request.priority[0].toUpperCase() + request.priority.slice(1)
    : '';

  const priorityBgColors: Record<string, string> = {
    Высокий: '#FEF2F2',
    Средний: '#FFFBEB',
    Низкий: '#F0FDF4',
  };
  const priorityBg = request.priority ? priorityBgColors[request.priority] : undefined;

  return (
    <TouchableOpacity
      style={[
        styles.requestCard,
        isActiveExecution && styles.requestCardInExecution,
      ]}
      onPress={() => onPress?.(String(request.id))}
      activeOpacity={0.7}
    >
      {/* HEADER */}
      <View style={styles.requestHeader}>
        <View style={styles.requestClient}>
          <GeistText weight={600} style={styles.clientAddress}>
            {address}
          </GeistText>

          {customer && (
            <GeistText weight={400} style={styles.clientName}>
              {customer}
            </GeistText>
          )}
        </View>

        {/* Номер заявки */}
        <GeistText weight={500} style={styles.requestIdText}>
          #{request.id}
        </GeistText>
      </View>

      {/* BADGES */}
      {(showStatus && statusData || typeof request.house !== 'string' && request.house?.commercial) && (
        <View style={styles.badgesRow}>
          {typeof request.house !== 'string' && request.house?.commercial && (
            <View style={styles.commercialBadge}>
              <GeistText weight={600} style={styles.commercialText}>
                Нежилое
              </GeistText>
            </View>
          )}
          {showStatus && statusData && (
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
                weight={500}
                style={[styles.statusBadgeText, { color: statusData.color }]}
              >
                {request.status}
              </GeistText>
            </View>
          )}
        </View>
      )}

      {/* PROBLEM */}
      {problem && (
        <GeistText weight={400} style={styles.problemText} numberOfLines={2}>
          {problem}
        </GeistText>
      )}

      {/* FOOTER */}
      {(request.created_at || request.priority || showStatus) && (
        <View
          style={[
            styles.footerWrapper,
            priorityBg ? { backgroundColor: priorityBg } : undefined,
          ]}
        >
          <View style={styles.requestFooter}>
            {request.created_at ? (
              <GeistText weight={400} style={styles.timeText}>
                {request.created_at.replace(' ', ' в ')}
              </GeistText>
            ) : (
              <View style={{ flex: 1 }} />
            )}

            {priority && (
              <GeistText
                weight={500}
                style={[
                  styles.priorityText,
                  {
                    color: priorityColors[request.priority] || '#52525B',
                  },
                ]}
              >
                {priority}
              </GeistText>
            )}
          </View>
        </View>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  bottomAction: {
    marginTop: 16,
  },
  actionButton: {
    backgroundColor: '#1F5EDB',
    paddingVertical: 16,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  actionButtonText: {
    fontSize: 16,
    color: '#FFFFFF',
  },
  footerWrapper: {
    marginHorizontal: -18,
    marginBottom: -18,
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F1F1',
    borderBottomLeftRadius: 14,
    borderBottomRightRadius: 14,
  },
  requestCard: {
    backgroundColor: '#FFFFFF',
    padding: 18,
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E4E4E7',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
    marginBottom: 12,
  },
  requestCardActive: {
    borderWidth: 1,
    borderColor: '#3B82F6',
    shadowColor: '#3B82F6',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 3,
  },
  requestCardInExecution: {
    borderWidth: 1.5,
    borderColor: '#007AFF',
    shadowColor: '#1687ff',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 2,
  },
  requestHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  requestClient: {
    flex: 1,
  },
  clientAddress: {
    fontSize: 17,
    color: '#18181B',
    lineHeight: 24,
  },
  clientName: {
    fontSize: 14,
    color: '#52525B',
    lineHeight: 20,
    marginTop: 2,
  },
  requestIdText: {
    fontSize: 14,
    color: '#52525B',
  },
  problemText: {
    fontSize: 15,
    color: '#27272A',
    lineHeight: 22,
    marginBottom: 10,
  },
  divider: {
    height: 1,
    backgroundColor: '#F1F1F1',
    marginVertical: 8,
  },
  requestFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  timeText: {
    fontSize: 13,
    color: '#71717A',
    flex: 1,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    marginRight: 8,
  },
  statusBadgeText: {
    fontSize: 12,
  },
  priorityText: {
    fontSize: 13,
    fontWeight: '500',
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 10,
  },
  commercialBadge: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  commercialText: {
    fontSize: 12,
    color: '#64748B',
  },
});
