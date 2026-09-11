import { ActiveOnlySwitch } from '@/components/ActiveOnlySwitch';
import OrganizationCard from '@/components/organizations/OrganizationCard';
import { PageHeader } from '@/components/PageHeader';
import { useHouses } from '@/hooks/useHouses';
import { useOrganizationsList } from '@/hooks/useOrganizationsList';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

const OrganizationsPage = () => {
  const router = useRouter();
  const { organizations, error, isLoading, mutate, showAll, setShowAll } =
    useOrganizationsList();
  const { houses } = useHouses();
  const [searchQuery, setSearchQuery] = useState('');

  const houseCountByOrg = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const house of houses ?? []) {
      if (house.organization_id != null) {
        counts[house.organization_id] = (counts[house.organization_id] ?? 0) + 1;
      }
    }
    return counts;
  }, [houses]);

  const filteredOrganizations = useMemo(() => {
    if (!searchQuery.trim()) return organizations;

    const query = searchQuery.toLowerCase().trim();
    return organizations.filter((org) =>
      org.name.toLowerCase().includes(query),
    );
  }, [searchQuery, organizations]);

  const handleCreateOrganization = () => {
    router.push('/organizations/create');
  };

  if (isLoading) {
    return (
      <View style={styles.container}>
        <PageHeader title="Организации" />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#007AFF" />
        </View>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.container}>
        <PageHeader title="Организации" />
        <View style={styles.errorContainer}>
          <Text style={styles.errorText}>
            {(error instanceof Error ? error.message : undefined) ||
              'Не удалось загрузить организации'}
          </Text>
          <TouchableOpacity onPress={() => mutate()}>
            <Text style={styles.retryText}>Повторить попытку</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Header */}
      <PageHeader
        title="Организации"
        subtitle={`${showAll ? 'Все' : 'Активные'} · ${filteredOrganizations.length}`}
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
            placeholder="Поиск по названию"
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
          onPress={handleCreateOrganization}
          activeOpacity={0.7}
        >
          <Ionicons name="add" size={24} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      {/* Organizations List */}
      <FlatList
        data={filteredOrganizations}
        keyExtractor={(item) => item.local_id}
        renderItem={({ item }) => (
          <OrganizationCard
            item={item}
            housesCount={houseCountByOrg[item.id] ?? 0}
            onPress={() =>
              router.push({
                pathname: `/organizations/[id]`,
                params: { id: item.local_id },
              })
            }
          />
        )}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        refreshing={isLoading}
        onRefresh={() => mutate()}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Ionicons name="briefcase-outline" size={64} color="#D1D1D6" />
            <Text style={styles.emptyText}>Организации не найдены</Text>
            <Text style={styles.emptySubtext}>
              {searchQuery
                ? 'Попробуйте изменить запрос'
                : 'Добавьте первую организацию'}
            </Text>
          </View>
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FCFCFD',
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
    paddingHorizontal: 16,
    paddingTop: 12,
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
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 60,
  },
  emptyText: {
    fontSize: 20,
    fontWeight: '600',
    color: '#3C3C43',
    marginTop: 16,
  },
  emptySubtext: {
    fontSize: 15,
    color: '#8E8E93',
    marginTop: 4,
  },
});

export default OrganizationsPage;
