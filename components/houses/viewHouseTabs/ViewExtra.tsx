import { GeistText } from '@/components/GeistText';
import { useUser } from '@/context/currentUser';
import { useHouseDetails } from '@/hooks/useHouseDetails';
import { isAdmin } from '@/lib/roles';
import { useLocalSearchParams } from 'expo-router';
import React from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const yesNo = (value: boolean | null | undefined) => (value ? 'Да' : 'Нет');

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

  // Always shown, even when false.
  const infrastructureRows = [
    { label: 'Наличие шлагбаума', value: yesNo(house.barrier) },
    { label: 'Наличие подвала', value: yesNo(house.basement) },
    { label: 'Наличие тех. этажа', value: yesNo(house.technical_floor) },
  ];

  // Shown only when filled in.
  const equipmentRows = [
    { label: 'ВРУ', value: house.vru },
    { label: 'ГВС', value: house.dhw },
    { label: 'ХВС', value: house.cws },
    { label: 'Теплоузел', value: house.heating_unit },
    { label: 'Насосная', value: house.pump },
  ].filter((item) => item.value);

  const renderTable = (rows: { label: string; value: string | null }[]) => (
    <View style={styles.table}>
      {rows.map((item, index) => (
        <View
          key={item.label}
          style={[styles.tableRow, index > 0 && styles.tableRowBorder]}
        >
          <View style={styles.tableCellLeft}>
            <GeistText weight={500} style={styles.tableCellText}>
              {item.label}
            </GeistText>
          </View>
          <View style={styles.tableCellRight}>
            <GeistText weight={600} style={styles.tableCellText}>
              {item.value}
            </GeistText>
          </View>
        </View>
      ))}
    </View>
  );

  return (
    <ScrollView
      style={styles.scrollView}
      contentContainerStyle={[
        styles.scrollContent,
        { paddingBottom: insets.bottom + (admin ? 110 : 32) },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.card}>
        <GeistText weight={600} style={styles.sectionTitle}>
          Инфраструктура
        </GeistText>
        {renderTable(infrastructureRows)}
      </View>

      {equipmentRows.length > 0 && (
        <View style={styles.card}>
          <GeistText weight={600} style={styles.sectionTitle}>
            Оборудование
          </GeistText>
          {renderTable(equipmentRows)}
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
  table: {
    borderWidth: 1,
    borderColor: '#E4E4E7',
    borderRadius: 8,
    overflow: 'hidden',
  },
  tableRow: {
    flexDirection: 'row',
  },
  tableRowBorder: {
    borderTopWidth: 1,
    borderTopColor: '#E4E4E7',
  },
  tableCellLeft: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRightWidth: 1,
    borderRightColor: '#E4E4E7',
    backgroundColor: '#FAFAFA',
  },
  tableCellRight: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  tableCellText: {
    fontSize: 14,
    color: '#18181B',
  },
});

export default ViewHouseExtra;
