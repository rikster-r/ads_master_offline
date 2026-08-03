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
  Alert,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import PagerView from 'react-native-pager-view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { queueOperation } from '@/sync/queueOperation';
import { removeHouseCascade } from '@/db/repositories/housesRepository';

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

  const tabs = useMemo(
    () => [
      { key: 'info', label: 'Инфо' },
      ...(canViewFullInfo ? [{ key: 'oo', label: 'ОО' }] : []),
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
    Alert.alert('Удалить дом', 'Вы уверены, что хотите удалить этот дом?', [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Удалить',
        style: 'destructive',
        onPress: async () => {
          try {
            if (!house) throw new Error('Дом не загружен');

            await queueOperation({
              primaryEntity: { type: 'house', localId: house.local_id },
              affectedEntities: [{ type: 'house', localId: house.local_id }],
              method: 'DELETE',
              endpointTemplate: `/houses/${house.local_id}`,
              // No request body for a DELETE — queueOperation stores
              // JSON.stringify(body ?? {}) so `undefined` here is safe and
              // ends up as '{}' in pending_operations.body_json.
              body: undefined,
              applyLocally: async (db) => {
                await removeHouseCascade(db, house.local_id);
              },
            });
            router.back();
          } catch (err) {
            Alert.alert('Ошибка', 'Не удалось удалить дом. Попробуйте снова.');
            console.error('Delete error:', err);
          }
        },
      },
    ]);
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
