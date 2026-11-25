import ViewHouseExtra from '@/components/houses/viewHouseTabs/ViewExtra';
import ViewHouseFiles from '@/components/houses/viewHouseTabs/ViewFiles';
import ViewHouseInfo from '@/components/houses/viewHouseTabs/ViewInfo';
import ViewHouseOrganization from '@/components/houses/viewHouseTabs/ViewOrganization';
import { GeistText } from '@/components/GeistText';
import ItemDetailsHeader from '@/components/ui/ItemDetailsHeader';
import { EditTabs } from '@/components/ui/EditTabs';
import { useUser } from '@/context/currentUser';
import { useHouseDetails } from '@/hooks/useHouseDetails';
import { isAdmin, isViewer } from '@/lib/roles';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import PagerView from 'react-native-pager-view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { removeHouseCascade } from '@/db/repositories/housesRepository';
import { useQueuedDelete } from '@/hooks/useQueuedDelete';
import { cleanupStaleFiles } from '@/sync/fileCache';

const HouseDetailPage = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useUser();
  const admin = !!user && isAdmin(user);
    const viewer = !!user && isViewer(user);
    const canViewFullInfo = admin || viewer;
  const [activeTab, setActiveTab] = useState('info');
  const pagerRef = useRef<PagerView>(null);

  const { house, error, isLoading, mutate: mutateHouse } = useHouseDetails(id);

  const { confirmDelete } = useQueuedDelete({
    entityType: 'house',
    confirmTitle: 'Удалить дом',
    confirmMessage: 'Вы уверены, что хотите удалить этот дом?',
    failureMessage: 'Не удалось удалить дом. Попробуйте снова.',
  });

  const tabs = useMemo(
    () => [
      { key: 'info', label: 'Инфо' },
      ...(canViewFullInfo ? [{ key: 'oo', label: 'ОО' }] : []),
      { key: 'other', label: 'Прочее' },
      { key: 'files', label: 'Файлы' },
    ],
    [canViewFullInfo],
  );

  const handleTabChange = useCallback(
    (tab: string) => {
      setActiveTab(tab);
      const index = tabs.findIndex((t) => t.key === tab);
      pagerRef.current?.setPage(index);
    },
    [tabs],
  );

  const handlePageSelected = useCallback(
    (index: number) => {
      setActiveTab(tabs[index].key);
    },
    [tabs],
  );

  const handleEdit = () => {
    router.push({
      pathname: `/houses/[id]/edit`,
      params: { id, tab: activeTab },
    });
  };

  const handleDelete = () => {
    let stalePaths: string[] = [];
    confirmDelete(() => {
      if (!house) throw new Error('Дом не загружен');

      return {
        localId: house.local_id,
        endpointTemplate: `/houses/${house.local_id}`,
        applyLocally: async (db) => {
          stalePaths = await removeHouseCascade(db, house.local_id);
        },
        baseUpdatedAt: house.id ? house.updated_at : undefined,
      };
    }, async () => {
      await cleanupStaleFiles(stalePaths);
      router.back();
    });
  };

  if (isLoading) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <ItemDetailsHeader title="Детали дома" />
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#18181B" />
        </View>
      </View>
    );
  }

  if (error) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <ItemDetailsHeader title="Детали дома" />
        <View style={styles.centered}>
          <Ionicons name="alert-circle-outline" size={64} color="#EF4444" />
          <GeistText weight={600} style={styles.errorText}>
            Не удалось загрузить данные
          </GeistText>
          <TouchableOpacity
            onPress={() => mutateHouse()}
            style={styles.retryButton}
          >
            <GeistText weight={600} style={styles.retryText}>
              Повторить попытку
            </GeistText>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ItemDetailsHeader
        title="Детали дома"
        actions={
          admin
            ? [
                { label: 'Редактировать', icon: 'create-outline', onPress: handleEdit },
                { label: 'Удалить', icon: 'trash-outline', onPress: handleDelete, destructive: true },
              ]
            : undefined
        }
      />
      <EditTabs tabs={tabs} activeTab={activeTab} onChange={handleTabChange} />

      <PagerView
        ref={pagerRef}
        style={styles.tabContent}
        initialPage={0}
        onPageSelected={(e) => handlePageSelected(e.nativeEvent.position)}
      >
        {[
          <View key="info" style={{ flex: 1 }}>
            <ViewHouseInfo />
          </View>,
          ...(canViewFullInfo
            ? [
                <View key="oo" style={{ flex: 1 }}>
                  <ViewHouseOrganization />
                </View>,
              ]
            : []),
          <View key="other" style={{ flex: 1 }}>
            <ViewHouseExtra />
          </View>,
          <View key="files" style={{ flex: 1 }}>
            <ViewHouseFiles />
          </View>,
        ]}
      </PagerView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FAFAFA',
  },
  tabContent: {
    flex: 1,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  errorText: {
    fontSize: 17,
    color: '#EF4444',
    marginTop: 16,
    marginBottom: 16,
  },
  retryButton: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    backgroundColor: '#18181B',
    borderRadius: 8,
  },
  retryText: {
    fontSize: 15,
    color: '#FFFFFF',
  },
});

export default HouseDetailPage;
