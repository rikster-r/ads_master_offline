import { GeistText } from '@/components/GeistText';
import { useUser } from '@/context/currentUser';
import { useHouseDetails } from '@/hooks/useHouseDetails';
import { isAdmin } from '@/lib/roles';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import React from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const ViewHouseExtra = () => {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useUser();
  const admin = !!user && isAdmin(user);
  const insets = useSafeAreaInsets();
  const { house, isLoading } = useHouseDetails(id);

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#18181B" />
      </View>
    );
  }

  if (!house) return null;

  const facilities = [
    { key: 'barrier', label: 'Шлагбаум', value: house.barrier },
    { key: 'basement', label: 'Подвал', value: house.basement },
    { key: 'technical_floor', label: 'Техэтаж', value: house.technical_floor },
    { key: 'vru', label: 'ВРУ', value: house.vru },
    { key: 'dhw', label: 'ГВС', value: house.dhw },
    { key: 'cws', label: 'ХВС', value: house.cws },
    { key: 'heating_unit', label: 'Теплоузел', value: house.heating_unit },
    { key: 'pump', label: 'Насос', value: house.pump },
  ].filter((f) => f.value !== null);

  const equipmentRows = [
    { label: 'ВРУ', value: house.vru },
    { label: 'ГВС', value: house.dhw },
    { label: 'ХВС', value: house.cws },
    { label: 'Теплоузел', value: house.heating_unit },
    { label: 'Насосная', value: house.pump },
  ].filter((item) => item.value);

  return (
    <ScrollView
      style={styles.scrollView}
      contentContainerStyle={[
        styles.scrollContent,
        { paddingBottom: insets.bottom + (admin ? 110 : 32) },
      ]}
      showsVerticalScrollIndicator={false}
    >
      {facilities.length > 0 ? (
        <View style={styles.card}>
          <GeistText weight={600} style={styles.sectionTitle}>
            Прочее
          </GeistText>
          <View style={styles.facilitiesGrid}>
            {facilities.map((facility) => (
              <View
                key={facility.key}
                style={[
                  styles.facilityBadge,
                  facility.value && styles.facilityBadgeActive,
                ]}
              >
                <GeistText
                  weight={500}
                  style={[
                    styles.facilityText,
                    facility.value && styles.facilityTextActive,
                  ]}
                >
                  {facility.label}
                </GeistText>
              </View>
            ))}
          </View>

          {equipmentRows.map((item, index) => (
            <View
              key={item.label}
              style={[styles.infoRow, index === 0 && styles.infoRowWithBorder]}
            >
              <GeistText weight={400} style={styles.infoLabel}>
                {item.label}
              </GeistText>
              <GeistText weight={600} style={[styles.infoValue, { maxWidth: '60%' }]}>
                {item.value}
              </GeistText>
            </View>
          ))}
        </View>
      ) : (
        <View style={styles.card}>
          <GeistText weight={400} style={styles.emptyText}>
            Нет дополнительной информации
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
  facilitiesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 4,
  },
  facilityBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    backgroundColor: '#FAFAFA',
    borderColor: '#E4E4E7',
    gap: 6,
  },
  facilityBadgeActive: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  facilityText: {
    fontSize: 13,
    color: '#A1A1AA',
  },
  facilityTextActive: {
    color: '#15803D',
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
  },
  infoRowWithBorder: {
    borderTopWidth: 1,
    borderTopColor: '#F1F1F1',
    marginTop: 10,
  },
  infoLabel: {
    fontSize: 14,
    color: '#52525B',
  },
  infoValue: {
    fontSize: 14,
    color: '#18181B',
    textAlign: 'right',
  },
  emptyText: {
    fontSize: 15,
    color: '#71717A',
    textAlign: 'center',
    paddingVertical: 8,
  },
});

export default ViewHouseExtra;
