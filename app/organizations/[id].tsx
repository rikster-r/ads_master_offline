import { GeistText } from '@/components/GeistText';
import ItemDetailsHeader from '@/components/ui/ItemDetailsHeader';
import { EditTabs } from '@/components/ui/EditTabs';
import ViewOrgInfo from '@/components/organizations/viewOrganizationTabs/ViewInfo';
import { ViewOrgEmployees } from '@/components/organizations/viewOrganizationTabs/ViewEmployees';
import { ViewOrgHouses } from '@/components/organizations/viewOrganizationTabs/ViewHouses';
import { useOrganizationDetails } from '@/hooks/useOrganizationDetails';
import { useUser } from '@/context/currentUser';
import { isAdmin } from '@/lib/roles';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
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
import { removeOrganizationCascade } from '@/db/repositories/organizationsRepository';

const tabs = [
  { key: 'info', label: 'Инфо' },
  { key: 'employees', label: 'Сотрудники' },
  { key: 'houses', label: 'Дома' },
];

const OrganizationDetailPage = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useUser();
  const admin = !!user && isAdmin(user);
  const [activeTab, setActiveTab] = useState('info');
  const pagerRef = useRef<PagerView>(null);

  const { organization, isLoading, error, mutateOrganization } = useOrganizationDetails(id);

  const handleTabChange = useCallback((tab: string) => {
    setActiveTab(tab);
    const index = tabs.findIndex((t) => t.key === tab);
    pagerRef.current?.setPage(index);
  }, []);

  const handlePageSelected = useCallback((index: number) => {
    setActiveTab(tabs[index].key);
  }, []);

  const handleEdit = () => {
    router.push({ pathname: `/organizations/[id]/edit`, params: { id, tab: activeTab } });
  };

  const handleDelete = () => {
    Alert.alert(
      'Удалить организацию',
      'Вы уверены, что хотите удалить эту организацию?',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: async () => {
            try {
              if (!organization) throw new Error('Организация не загружена');

              await queueOperation({
                primaryEntity: { type: 'organization', localId: organization.local_id },
                affectedEntities: [{ type: 'organization', localId: organization.local_id }],
                method: 'DELETE',
                endpointTemplate: `/organizations/${organization.local_id}`,
                // No request body for a DELETE — queueOperation stores
                // JSON.stringify(body ?? {}) so `undefined` here is safe and
                // ends up as '{}' in pending_operations.body_json.
                body: undefined,
                applyLocally: async (db) => {
                  await removeOrganizationCascade(db, organization.local_id);
                },
              });
              router.back();
            } catch (err) {
              Alert.alert(
                'Ошибка',
                'Не удалось удалить организацию. Попробуйте снова.',
              );
              console.error('Delete error:', err);
            }
          },
        },
      ],
    );
  };

  if (isLoading) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <ItemDetailsHeader title="Детали организации" />
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#18181B" />
        </View>
      </View>
    );
  }

  if (error) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <ItemDetailsHeader title="Детали организации" />
        <View style={styles.centered}>
          <Ionicons name="alert-circle-outline" size={64} color="#EF4444" />
          <GeistText weight={600} style={styles.errorText}>
            Не удалось загрузить данные
          </GeistText>
          <TouchableOpacity
            onPress={() => mutateOrganization()}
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
        title="Детали организации"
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
        <View key="info" style={{ flex: 1 }}>
          <ViewOrgInfo />
        </View>
        <View key="employees" style={{ flex: 1 }}>
          <ViewOrgEmployees />
        </View>
        <View key="houses" style={{ flex: 1 }}>
          <ViewOrgHouses />
        </View>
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

export default OrganizationDetailPage;
