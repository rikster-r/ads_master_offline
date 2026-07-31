import { useCalls, CallDirection } from '@/hooks/useCalls';
import React, { useRef, useState } from 'react';
import { StyleSheet, View, ActivityIndicator } from 'react-native';
import PagerView from 'react-native-pager-view';

import { GeistText } from '@/components/GeistText';
import { PageHeader } from '@/components/PageHeader';
import { CallCardsList } from '@/components/calls/CallCardsList';
import { StatusTabs } from '@/components/StatusTabs';

const directionMap: Record<string, CallDirection> = {
  Входящие: 'incoming',
  Исходящие: 'outgoing',
};

const tabNames = Object.keys(directionMap);

const CallsPage = () => {
  const [selectedTab, setSelectedTab] = useState(tabNames[0]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const pagerRef = useRef<PagerView>(null);

  const incomingTab = useCalls(directionMap['Входящие']);
  const outgoingTab = useCalls(directionMap['Исходящие']);

  const tabData: Record<string, ReturnType<typeof useCalls>> = {
    Входящие: incomingTab,
    Исходящие: outgoingTab,
  };

  const activeTab = tabData[selectedTab];

  const tabItemsCount: Record<string, number> = {
    Входящие: incomingTab.pagination.total,
    Исходящие: outgoingTab.pagination.total,
  };

  const totalCount = incomingTab.pagination.total + outgoingTab.pagination.total;

  const handleRefresh = async (tab: ReturnType<typeof useCalls>) => {
    setIsRefreshing(true);
    await tab.refresh();
    setIsRefreshing(false);
  };

  const handleTabSelect = (tab: string) => {
    setSelectedTab(tab);
    const index = tabNames.indexOf(tab);
    pagerRef.current?.setPage(index);
  };

  const handlePageSelected = (index: number) => {
    setSelectedTab(tabNames[index]);
  };

  if (activeTab.isLoading) {
    return (
      <View style={styles.container}>
        <PageHeader title="Звонки" subtitle="Загрузка..." />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#007AFF" />
        </View>
      </View>
    );
  }

  if (activeTab.error) {
    return (
      <View style={styles.container}>
        <PageHeader title="Звонки" subtitle="Ошибка" />
        <View style={styles.errorContainer}>
          <GeistText style={styles.errorText}>
            {activeTab.error?.message || 'Не удалось загрузить звонки'}
          </GeistText>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <PageHeader title="Звонки" subtitle={`Всего: ${totalCount}`} />

      <StatusTabs
        tabs={tabNames}
        selected={selectedTab}
        onSelect={handleTabSelect}
        tabItemsCount={tabItemsCount}
      />

      <PagerView
        ref={pagerRef}
        style={{ flex: 1 }}
        initialPage={tabNames.indexOf(selectedTab)}
        onPageSelected={(e) => handlePageSelected(e.nativeEvent.position)}
      >
        {tabNames.map((tab) => {
          const currentTab = tabData[tab];

          return (
            <View key={tab} style={{ flex: 1 }}>
              {currentTab.isLoading ? (
                <View style={styles.loadingContainer}>
                  <ActivityIndicator size="large" color="#007AFF" />
                </View>
              ) : (
                <CallCardsList
                  calls={currentTab.calls}
                  direction={directionMap[tab]}
                  onEndReached={currentTab.fetchNextPage}
                  isLoadingMore={currentTab.isLoadingMore}
                  ListFooterComponent={
                    currentTab.isLoadingMore ? (
                      <ActivityIndicator
                        size="small"
                        color="#007AFF"
                        style={{ marginVertical: 16 }}
                      />
                    ) : null
                  }
                  onRefresh={() => handleRefresh(currentTab)}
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

export default CallsPage;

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
});
