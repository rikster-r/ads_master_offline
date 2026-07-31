import { activeExecutionStatuses, userStatusMap } from '@/constants/requests';
import { useUser } from '@/context/currentUser';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useState, useRef } from 'react';
import {
  StyleSheet,
  View,
  ActivityIndicator,
  Text,
  TouchableOpacity,
} from 'react-native';
import PagerView from 'react-native-pager-view';
import { GeistText } from '@/components/GeistText';
import { PageHeader } from '@/components/PageHeader';
import { RequestCardsList } from '@/components/requests/RequestCardsList';
import { StatusTabs } from '@/components/StatusTabs';
import { useRequests } from '@/hooks/useRequests';
import {
  filterByShiftsHistory,
  filterByStatus,
  sortActiveFirst,
} from '@/lib/requests';

const RequestsPage = () => {
  const router = useRouter();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const pagerRef = useRef<PagerView>(null);
  const {
    shiftActive,
    startShift,
    pastShiftsRequestIds,
    currentShiftRequestIds,
  } = useUser();
  const { requests, isLoading, error, refresh } = useRequests();
  const statusKeys = Object.keys(userStatusMap);
  const [selectedStatus, setSelectedStatus] = useState(tab && statusKeys.includes(tab) ? tab : 'Принятые');

  const newRequestsCount = useMemo(() => {
    if (!requests) return 0;
    return requests.filter((r) => r.status === 'Отправлено исполнителю').length;
  }, [requests]);

  const visibleRequestsCount = useMemo(() => {
    if (!requests) return 0;
    const activeStatuses = [
      ...userStatusMap['Новые'],
      ...userStatusMap['Принятые'],
    ];
    return requests
      .filter((r) => activeStatuses.includes(r.status))
      .filter((r) =>
        filterByShiftsHistory(
          pastShiftsRequestIds,
          currentShiftRequestIds,
          r.status,
        ),
      ).length;
  }, [requests, pastShiftsRequestIds, currentShiftRequestIds]);

  const handleRequestPress = (requestId: string) => {
    router.push(`/requests/${requestId}`);
  };

  const handleTabSelect = (status: string) => {
    setSelectedStatus(status);
    const index = statusKeys.indexOf(status);
    pagerRef.current?.setPage(index);
  };

  const handlePageSelected = (index: number) => {
    setSelectedStatus(statusKeys[index]);
  };

  const handleStartShift = () => {
    startShift();
    refresh();
    const newIndex = statusKeys.indexOf('Новые');
    if (newIndex >= 0) handleTabSelect('Новые');
  };

  // Shift not started
  if (!shiftActive) {
    return (
      <View style={styles.shiftContainer}>
        <GeistText weight={700} style={styles.shiftTitle}>
          Смена не начата
        </GeistText>
        <GeistText weight={400} style={styles.shiftSubtitle}>
          Нажмите кнопку чтобы начать смену и принимать заявки
        </GeistText>
        <TouchableOpacity
          style={styles.startShiftButton}
          onPress={handleStartShift}
        >
          <GeistText weight={600} style={styles.startShiftButtonText}>
            Начать смену
          </GeistText>
        </TouchableOpacity>
      </View>
    );
  }

  // Loading state
  if (isLoading) {
    return (
      <View style={styles.container}>
        <PageHeader title="Заявки" />
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#007AFF" />
          <Text style={styles.loadingText}>Загрузка заявок...</Text>
        </View>
      </View>
    );
  }

  // Error state
  if (error) {
    return (
      <View style={styles.container}>
        <PageHeader title="Заявки" />
        <View style={styles.centerContainer}>
          <Text style={styles.errorIcon}>⚠️</Text>
          <Text style={styles.errorTitle}>Ошибка загрузки</Text>
          <Text style={styles.errorMessage}>
            {error.message || 'Не удалось загрузить заявки. Попробуйте позже.'}
          </Text>
          <TouchableOpacity
            style={styles.retryButton}
            onPress={() => refresh()}
            activeOpacity={0.7}
          >
            <Text style={styles.retryButtonText}>Повторить попытку</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <PageHeader
        title="Заявки"
        subtitle={requests && `Всего: ${visibleRequestsCount}`}
      />
      <StatusTabs
        tabs={statusKeys}
        selected={selectedStatus}
        onSelect={handleTabSelect}
        tabItemsCount={{
          Новые: newRequestsCount,
        }}
      />
      <PagerView
        ref={pagerRef}
        style={{ flex: 1 }}
        initialPage={statusKeys.indexOf(selectedStatus)}
        onPageSelected={(e) => handlePageSelected(e.nativeEvent.position)}
      >
        {statusKeys.map((status) => {
          const filtered = (requests ?? [])
            .filter(filterByStatus(status, userStatusMap))
            .filter(
              filterByShiftsHistory(
                pastShiftsRequestIds,
                currentShiftRequestIds,
                status,
              ),
            )
            .sort(sortActiveFirst(activeExecutionStatuses));

          return (
            <View key={status} style={{ flex: 1 }}>
              <RequestCardsList
                requests={filtered}
                onRequestPress={handleRequestPress}
              />
            </View>
          );
        })}
      </PagerView>
    </View>
  );
};

export default RequestsPage;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FCFCFD',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 16,
    color: '#666',
  },
  errorIcon: {
    fontSize: 48,
    marginBottom: 16,
  },
  errorTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  errorMessage: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 24,
  },
  retryButton: {
    backgroundColor: '#007AFF',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  retryButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
  shiftContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
    backgroundColor: '#FCFCFD',
  },
  shiftTitle: {
    fontSize: 22,
    color: '#09090B',
    marginBottom: 12,
    textAlign: 'center',
  },
  shiftSubtitle: {
    fontSize: 15,
    color: '#71717A',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 32,
  },
  startShiftButton: {
    backgroundColor: '#007AFF',
    paddingHorizontal: 32,
    paddingVertical: 14,
    borderRadius: 12,
  },
  startShiftButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
  },
});
