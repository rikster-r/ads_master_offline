import { adminStatusMap } from '@/constants/requests';
import { useAdminRequests } from '@/hooks/useAdminRequests';
import { useRouter } from 'expo-router';
import React, { useState, useRef } from 'react';
import { StyleSheet, View, ActivityIndicator } from 'react-native';
import PagerView from 'react-native-pager-view';

import { GeistText } from '@/components/GeistText';
import { PageHeader } from '@/components/PageHeader';
import { RequestCardsList } from '@/components/requests/RequestCardsList';
import { StatusTabs } from '@/components/StatusTabs';

const AdminRequestsPage = () => {
  const [selectedStatus, setSelectedStatus] = useState('Новые');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const router = useRouter();
  const pagerRef = useRef<PagerView>(null);

  const statusKeys = Object.keys(adminStatusMap);

  const newTab = useAdminRequests(adminStatusMap['Новые']);
  const inProgressTab = useAdminRequests(adminStatusMap['На исполнении']);
  const completedTab = useAdminRequests(adminStatusMap['Выполнена']);
  const cancelledTab = useAdminRequests(adminStatusMap['Отменена']);

  const tabData: Record<string, ReturnType<typeof useAdminRequests>> = {
    Новые: newTab,
    'На исполнении': inProgressTab,
    Выполнена: completedTab,
    Отменена: cancelledTab,
  };

  const activeTab = tabData[selectedStatus];

  const tabItemsCount: Record<string, number> = {
    Новые: newTab.pagination.total,
    'На исполнении': inProgressTab.pagination.total,
    Выполнена: completedTab.pagination.total,
    Отменена: cancelledTab.pagination.total,
  };

  const totalCount =
    newTab.pagination.total +
    inProgressTab.pagination.total +
    completedTab.pagination.total +
    cancelledTab.pagination.total;

  const handleRefresh = async (tab: ReturnType<typeof useAdminRequests>) => {
    setIsRefreshing(true);
    await tab.refresh();
    setIsRefreshing(false);
  };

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

  if (activeTab.isLoading) {
    return (
      <View style={styles.container}>
        <PageHeader title="Всего заявок" subtitle="Загрузка..." />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#007AFF" />
        </View>
      </View>
    );
  }

  if (activeTab.error) {
    return (
      <View style={styles.container}>
        <PageHeader title="Всего заявок" subtitle="Ошибка" />
        <View style={styles.errorContainer}>
          <GeistText style={styles.errorText}>
            {activeTab.error?.message || 'Не удалось загрузить заявки'}
          </GeistText>
          <GeistText style={styles.retryText} onPress={() => {}}>
            Повторить попытку
          </GeistText>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <PageHeader title="Всего заявок" subtitle={`Всего: ${totalCount}`} />

      <StatusTabs
        tabs={statusKeys}
        selected={selectedStatus}
        onSelect={handleTabSelect}
        tabItemsCount={tabItemsCount}
      />

      <PagerView
        ref={pagerRef}
        style={{ flex: 1 }}
        initialPage={statusKeys.indexOf(selectedStatus)}
        onPageSelected={(e) => handlePageSelected(e.nativeEvent.position)}
      >
        {statusKeys.map((status) => {
          const tab = tabData[status];

          return (
            <View key={status} style={{ flex: 1 }}>
              {tab.isLoading ? (
                <View style={styles.loadingContainer}>
                  <ActivityIndicator size="large" color="#007AFF" />
                </View>
              ) : (
                <RequestCardsList
                  requests={tab.requests}
                  onRequestPress={handleRequestPress}
                  onEndReached={tab.fetchNextPage}
                  isLoadingMore={tab.isLoadingMore}
                  showStatus={status === 'На исполнении'}
                  ListFooterComponent={
                    tab.isLoadingMore ? (
                      <ActivityIndicator
                        size="small"
                        color="#007AFF"
                        style={{ marginVertical: 16 }}
                      />
                    ) : null
                  }
                  onRefresh={() => handleRefresh(tab)}
                  refreshing={isRefreshing}
                />
              )}
            </View>
          );
        })}
      </PagerView>
    </View>
  );
};

export default AdminRequestsPage;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FCFCFD',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  errorText: {
    fontSize: 16,
    color: '#FF3B30',
    textAlign: 'center',
    marginBottom: 16,
  },
  retryText: {
    fontSize: 16,
    color: '#007AFF',
    fontWeight: '600',
  },
});
