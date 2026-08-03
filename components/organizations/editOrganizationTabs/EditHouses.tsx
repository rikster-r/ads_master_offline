import { GeistText } from '@/components/GeistText';
import { useOrganizationDetails } from '@/hooks/useOrganizationDetails';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { queueOperation } from '@/sync/queueOperation';
import { removeHouseCascade } from '@/db/repositories/housesRepository';

export const EditOrgHouses = () => {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const [searchQuery, setSearchQuery] = useState('');
  const { houses, isLoading, mutateHouses } = useOrganizationDetails(id);
  const router = useRouter();

  const filteredHouses = useMemo(() => {
    if (!houses) return [];

    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase().trim();
      return houses.filter(
        (house: House) =>
          (house.full_address?.toLowerCase().includes(query) ?? false) ||
          (house.street?.toLowerCase().includes(query) ?? false) ||
          (house.number?.toLowerCase().includes(query) ?? false),
      );
    }

    return houses;
  }, [searchQuery, houses]);

  const handleDelete = (houseLocalId: string) => {
    Alert.alert('Удалить дом', 'Вы уверены, что хотите удалить этот дом?', [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Удалить',
        style: 'destructive',
        onPress: async () => {
          try {
            if (!houseLocalId) throw new Error('Дом не загружен');

            await queueOperation({
              primaryEntity: { type: 'house', localId: houseLocalId },
              affectedEntities: [{ type: 'house', localId: houseLocalId }],
              method: 'DELETE',
              endpointTemplate: `/houses/${houseLocalId}`,
              // No request body for a DELETE — queueOperation stores
              // JSON.stringify(body ?? {}) so `undefined` here is safe and
              // ends up as '{}' in pending_operations.body_json.
              body: undefined,
              applyLocally: async (db) => {
                await removeHouseCascade(db, houseLocalId);
              },
            });

            await mutateHouses();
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
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#18181B" />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.scrollView}
      contentContainerStyle={[
        styles.scrollContent,
        { paddingBottom: insets.bottom + 110 },
      ]}
      showsVerticalScrollIndicator={false}
    >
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
            placeholder="Поиск"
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
          onPress={() => router.push({ pathname: '/houses/create' })}
          activeOpacity={0.7}
        >
          <Ionicons name="add" size={24} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      {filteredHouses.length > 0 ? (
        <View style={styles.card}>
          <GeistText weight={600} style={styles.sectionTitle}>
            Дома ({filteredHouses.length})
          </GeistText>
          {filteredHouses.map((house: House & { local_id: string }, index: number) => (
            <View
              key={house.local_id}
              style={[styles.houseRow, index > 0 && styles.houseRowBorder]}
            >
              <TouchableOpacity
                style={styles.houseMain}
                activeOpacity={0.7}
                onPress={() =>
                  router.push({
                    pathname: '/houses/[id]',
                    params: { id: house.local_id },
                  })
                }
              >
                <Ionicons
                  name="location-outline"
                  size={20}
                  color="#007AFF"
                  style={styles.locationIcon}
                />
                <View style={styles.houseInfo}>
                  <GeistText weight={600} style={styles.houseAddress}>
                    {house.street}, {house.number}
                  </GeistText>
                  <GeistText weight={400} style={styles.houseCity}>
                    {house.city}
                  </GeistText>
                </View>
                {house.commercial && (
                  <View style={styles.commercialBadge}>
                    <GeistText weight={500} style={styles.commercialText}>
                      Нежилое
                    </GeistText>
                  </View>
                )}
              </TouchableOpacity>
              <View style={styles.actionButtons}>
                <TouchableOpacity
                  style={styles.iconButton}
                  onPress={() =>
                    router.push({
                      pathname: '/houses/[id]/edit',
                      params: { id: house.local_id },
                    })
                  }
                >
                  <Ionicons name="pencil" size={16} color="#007AFF" />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.iconButton}
                  onPress={() => handleDelete(house.local_id)}
                >
                  <Ionicons name="trash-outline" size={16} color="#FF3B30" />
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </View>
      ) : (
        <View style={styles.emptyContainer}>
          <Ionicons name="business-outline" size={64} color="#D4D4D8" />
          <GeistText weight={600} style={styles.emptyText}>
            Дома отсутствуют
          </GeistText>
          <GeistText weight={400} style={styles.emptySubtext}>
            Нажмите +, чтобы добавить дом
          </GeistText>
        </View>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  scrollView: {
    flex: 1,
    backgroundColor: '#FAFAFA',
  },
  scrollContent: {
    padding: 16,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#FAFAFA',
  },
  searchSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  searchContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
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
    borderRadius: 22,
    backgroundColor: '#007AFF',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  card: {
    backgroundColor: '#FFFFFF',
    padding: 18,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E4E4E7',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 17,
    color: '#18181B',
    marginBottom: 16,
  },
  houseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
  },
  houseRowBorder: {
    borderTopWidth: 1,
    borderTopColor: '#F1F1F1',
    marginTop: 12,
    paddingTop: 12,
  },
  houseMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  locationIcon: {
    marginTop: 2,
    marginRight: 8,
  },
  houseInfo: {
    flex: 1,
    marginRight: 8,
  },
  houseAddress: {
    fontSize: 15,
    color: '#18181B',
    marginBottom: 2,
  },
  houseCity: {
    fontSize: 13,
    color: '#71717A',
  },
  commercialBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FDE68A',
    marginRight: 8,
  },
  commercialText: {
    fontSize: 11,
    color: '#92400E',
  },
  actionButtons: {
    flexDirection: 'row',
    gap: 8,
  },
  iconButton: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F2F2F7',
  },
  emptyContainer: {
    flex: 1,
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
