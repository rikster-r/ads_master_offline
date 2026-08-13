import { GeistText } from '@/components/GeistText';
import HouseCard from '@/components/houses/HouseCard';
import { PageHeader } from '@/components/PageHeader';
import { useHousesList } from '@/hooks/useHousesList';
import { useAddressTypes } from '@/hooks/useAddressTypes';
import { useOrganizations } from '@/hooks/useOrganizations';
import { sortHouses } from '@/lib/houses';
import { Ionicons } from '@expo/vector-icons';
import { LegendList } from '@legendapp/list/react-native';
import { useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

// Custom track+thumb (a native RN Switch can't be sized/styled to match
// the rest of the header) — larger than PageHeader's 40x40 profile button,
// per explicit design direction to make it more prominent/tappable.
const ActiveOnlySwitch = ({
  value,
  onValueChange,
}: {
  value: boolean;
  onValueChange: (value: boolean) => void;
}) => (
  <TouchableOpacity
    style={styles.activeOnlySwitch}
    onPress={() => onValueChange(!value)}
    activeOpacity={0.7}
  >
    <View style={[styles.switchTrack, value && styles.switchTrackOn]}>
      <View style={[styles.switchThumb, value && styles.switchThumbOn]} />
    </View>
  </TouchableOpacity>
);

const HousesPage = () => {
  const [searchQuery, setSearchQuery] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const router = useRouter();
  const {
    houses,
    total,
    showAll,
    setShowAll,
    isLoading,
    isLoadingMore,
    error,
    fetchNextPage,
    refresh,
  } = useHousesList();
  const { addressTypeMap } = useAddressTypes();
  const { organizations } = useOrganizations();

  const organizationNameMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const organization of organizations ?? []) {
      map.set(organization.id, organization.name);
    }
    return map;
  }, [organizations]);

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await refresh();
    setIsRefreshing(false);
  }, [refresh]);

  const filteredHouses = useMemo(() => {
    const sorted = sortHouses(houses);
    if (!searchQuery.trim()) return sorted;
    const query = searchQuery.toLowerCase().trim();
    return sorted.filter(
      (h) =>
        (h.full_address?.toLowerCase().includes(query) ?? false) ||
        (h.street?.toLowerCase().includes(query) ?? false) ||
        (h.number?.toLowerCase().includes(query) ?? false),
    );
  }, [searchQuery, houses]);

  const handleCreateRedirect = useCallback(() => {
    router.push('/houses/create');
  }, [router]);

  const handleHousePress = useCallback(
    (localId: string) => {
      router.push({
        pathname: `/houses/[id]`,
        params: { id: localId },
      });
    },
    [router],
  );

  const renderHouseItem = useCallback(
    ({ item }: { item: House & { local_id: string } }) => (
      <HouseCard
        item={item}
        addressTypeName={addressTypeMap.get(item.address_type_id)}
        organizationName={
          item.organization_id != null
            ? organizationNameMap.get(item.organization_id)
            : null
        }
        onPress={() => handleHousePress(item.local_id)}
      />
    ),
    [addressTypeMap, organizationNameMap, handleHousePress],
  );

  if (isLoading) {
    return (
      <View style={styles.container}>
        <PageHeader title="Дома" />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#18181B" />
        </View>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.container}>
        <PageHeader title="Дома" />
        <View style={styles.errorContainer}>
          <Ionicons name="alert-circle-outline" size={64} color="#EF4444" />
          <GeistText weight={600} style={styles.errorText}>
            Не удалось загрузить дома
          </GeistText>
          <TouchableOpacity onPress={() => refresh()} style={styles.retryButton}>
            <GeistText weight={600} style={styles.retryText}>
              Повторить попытку
            </GeistText>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Header */}
      <PageHeader
        title="Дома"
        subtitle={`${filteredHouses.length} из ${total} · ${showAll ? 'все' : 'активные'}`}
        rightAccessory={
          <ActiveOnlySwitch value={showAll} onValueChange={setShowAll} />
        }
      />

      {/* Search Bar */}
      <View style={styles.searchSection}>
        <View style={styles.searchContainer}>
          <Ionicons
            name="search-outline"
            size={20}
            color="#71717A"
            style={styles.searchIcon}
          />
          <TextInput
            style={styles.searchInput}
            placeholder="Поиск по адресу..."
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholderTextColor="#A1A1AA"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity
              onPress={() => setSearchQuery('')}
              style={styles.clearButton}
            >
              <Ionicons name="close-circle" size={20} color="#71717A" />
            </TouchableOpacity>
          )}
        </View>

        <TouchableOpacity
          style={styles.addButton}
          onPress={handleCreateRedirect}
          activeOpacity={0.7}
        >
          <Ionicons name="add" size={24} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      {/* Houses List */}
      <LegendList
        data={filteredHouses}
        keyExtractor={(item) => item.local_id}
        renderItem={renderHouseItem}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        refreshing={isRefreshing}
        onRefresh={handleRefresh}
        onEndReached={fetchNextPage}
        onEndReachedThreshold={0.5}
        estimatedItemSize={180}
        recycleItems
        ListFooterComponent={
          isLoadingMore ? (
            <ActivityIndicator
              size="small"
              color="#18181B"
              style={{ marginVertical: 16 }}
            />
          ) : null
        }
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Ionicons name="home-outline" size={64} color="#D4D4D8" />
            <GeistText weight={600} style={styles.emptyText}>
              Дома не найдены
            </GeistText>
            <GeistText weight={400} style={styles.emptySubtext}>
              Попробуйте изменить запрос
            </GeistText>
          </View>
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FAFAFA',
  },
  activeOnlySwitch: {
    width: 52,
    height: 52,
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
  },
  switchTrack: {
    width: 44,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#D4D4D8',
    padding: 2,
    justifyContent: 'center',
  },
  switchTrackOn: {
    backgroundColor: '#007AFF',
  },
  switchThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
  },
  switchThumbOn: {
    transform: [{ translateX: 20 }],
  },
  searchSection: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F1F1',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  searchContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FAFAFA',
    paddingHorizontal: 14,
    borderRadius: 100,
    height: 44,
    borderWidth: 1,
    borderColor: '#E4E4E7',
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: '#18181B',
    paddingVertical: 0,
  },
  clearButton: {
    padding: 4,
  },
  addButton: {
    width: 44,
    height: 44,
    borderRadius: '100%',
    backgroundColor: '#007AFF',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  listContent: {
    padding: 16,
    paddingBottom: 32,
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
    fontSize: 17,
    color: '#EF4444',
    marginTop: 16,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: 16,
    paddingHorizontal: 20,
    paddingVertical: 10,
    backgroundColor: '#1F5EDB',
    borderRadius: 8,
  },
  retryText: {
    fontSize: 15,
    color: '#FFFFFF',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 80,
  },
  emptyText: {
    fontSize: 18,
    color: '#18181B',
    marginTop: 16,
  },
  emptySubtext: {
    fontSize: 14,
    color: '#71717A',
    marginTop: 4,
  },
});

export default HousesPage;
