import { GeistText } from '@/components/GeistText';
import { useUser } from '@/context/currentUser';
import { useHouseDetails } from '@/hooks/useHouseDetails';
import { isAdmin, isViewer } from '@/lib/roles';
import { isMaintenanceEndOpenEnded, splitDatetime } from '@/utils/dates';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import React from 'react';
import {
  ActivityIndicator,
  Linking,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const DAYS_OF_WEEK = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

const ViewHouseInfo = () => {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useUser();
  const admin = !!user && isAdmin(user);
  const viewer = !!user && isViewer(user);
  const canViewFullInfo = admin || viewer;
  const insets = useSafeAreaInsets();
  const { house, branch, organization, addressType, isLoading } =
    useHouseDetails(id);

  const openInMaps = () => {
    if (house?.lat && house?.long) {
      const url = `https://maps.google.com/?q=${house.lat},${house.long}`;
      Linking.openURL(url);
    }
  };

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#18181B" />
      </View>
    );
  }

  if (!house) return null;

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
      {/* Address Card */}
      <View style={styles.card}>
        <View style={styles.addressHeader}>
          <View style={styles.addressMain}>
            <View style={styles.iconContainer}>
              <Ionicons name="location" size={22} color="#18181B" />
            </View>
            <View style={styles.addressTexts}>
              <GeistText weight={600} style={styles.addressStreet}>
                {house.street}, {house.number}
              </GeistText>
              <GeistText weight={400} style={styles.addressCity}>
                {house.city}
                {house.region ? `, ${house.region}` : ''}
              </GeistText>
              {house.commercial && addressType && (addressType as any).name && (
                <GeistText weight={400} style={styles.addressType}>
                  {(addressType as any).name}
                </GeistText>
              )}
            </View>
          </View>
          {house.commercial && (
            <View style={styles.commercialBadge}>
              <GeistText weight={600} style={styles.commercialText}>
                Нежилое
              </GeistText>
            </View>
          )}
        </View>

        {house.full_address && (
          <>
            <View style={styles.divider} />
            <GeistText weight={400} style={styles.fullAddress}>
              {house.full_address}
            </GeistText>
          </>
        )}

        {house.complex && (
          <>
            <View style={styles.divider} />
            <View style={styles.complexRow}>
              <Ionicons name="business-outline" size={18} color="#52525B" />
              <GeistText weight={400} style={styles.complexLabel}>
                Жилой комплекс
              </GeistText>
              <GeistText weight={600} style={styles.complexValue}>
                {house.complex}
              </GeistText>
            </View>
          </>
        )}

        {house?.lat && house?.long && (
          <>
            <View style={styles.divider} />
            <TouchableOpacity style={styles.mapButton} onPress={openInMaps}>
              <Ionicons name="map-outline" size={18} color="#18181B" />
              <GeistText weight={500} style={styles.mapButtonText}>
                Открыть на карте
              </GeistText>
              <Ionicons name="chevron-forward" size={18} color="#A1A1AA" />
            </TouchableOpacity>
          </>
        )}
      </View>

      {/* Building Stats */}
      <View style={styles.card}>
        <GeistText weight={600} style={styles.sectionTitle}>
          Характеристики здания
        </GeistText>
        <View style={styles.statsGrid}>
          <View style={styles.statItem}>
            <Ionicons name="business-outline" size={20} color="#52525B" />
            <GeistText weight={400} style={styles.statLabel}>
              Подъездов
            </GeistText>
            <GeistText weight={600} style={styles.statValue}>
              {house.count_entrance || '—'}
            </GeistText>
          </View>
          <View style={styles.statItem}>
            <Ionicons name="layers-outline" size={20} color="#52525B" />
            <GeistText weight={400} style={styles.statLabel}>
              Этажей
            </GeistText>
            <GeistText weight={600} style={styles.statValue}>
              {house.count_floor || '—'}
            </GeistText>
          </View>
          {canViewFullInfo && (
            <>
              <View style={styles.statItem}>
                <Ionicons name="home-outline" size={20} color="#52525B" />
                <GeistText weight={400} style={styles.statLabel}>
                  Квартир
                </GeistText>
                <GeistText weight={600} style={styles.statValue}>
                  {house.count_apartment || '—'}
                </GeistText>
              </View>
              <View style={styles.statItem}>
                <Ionicons name="resize-outline" size={20} color="#52525B" />
                <GeistText weight={400} style={styles.statLabel}>
                  Площадь
                </GeistText>
                <GeistText weight={600} style={styles.statValue}>
                  {house.square
                    ? `${parseFloat(house.square).toFixed(0)} м²`
                    : '—'}
                </GeistText>
              </View>
            </>
          )}
        </View>
      </View>

      {/* Access Information */}
      {(house.intercom_code || house.key_location) && (
        <View style={styles.card}>
          <GeistText weight={600} style={styles.sectionTitle}>
            Доступ и безопасность
          </GeistText>
          {house.intercom_code && (
            <View style={styles.infoRow}>
              <View style={styles.infoLeft}>
                <Ionicons name="keypad-outline" size={18} color="#52525B" />
                <GeistText weight={400} style={styles.infoLabel}>
                  Код домофона
                </GeistText>
              </View>
              <GeistText
                weight={600}
                style={[styles.infoValue, { maxWidth: '55%' }]}
              >
                {house.intercom_code}
              </GeistText>
            </View>
          )}
          {house.key_location && (
            <View
              style={[
                styles.infoRow,
                house.intercom_code && styles.infoRowWithBorder,
              ]}
            >
              <View style={styles.infoLeft}>
                <Ionicons name="key-outline" size={18} color="#52525B" />
                <GeistText weight={400} style={styles.infoLabel}>
                  Расположение ключей
                </GeistText>
              </View>
              <GeistText weight={600} style={styles.infoValue}>
                {house.key_location}
              </GeistText>
            </View>
          )}
        </View>
      )}

      {/* Maintenance Schedule */}
      {canViewFullInfo && (
        <View style={styles.card}>
          <GeistText weight={600} style={styles.sectionTitle}>
            График обслуживания
          </GeistText>

          <View style={styles.scheduleItem}>
            <View style={styles.scheduleLeft}>
              <Ionicons name="time-outline" size={18} color="#52525B" />
              <GeistText weight={400} style={styles.scheduleLabel}>
                Время работы
              </GeistText>
            </View>
            <View style={{ flexDirection: 'column', alignItems: 'flex-end' }}>
              <GeistText weight={600} style={styles.infoValue}>
                С {splitDatetime(house.exist_time).time || house.maintenance_from}
              </GeistText>
              <GeistText weight={600} style={styles.infoValue}>
                По {splitDatetime(house.arrival_time).time || house.maintenance_to}
              </GeistText>
            </View>
          </View>

          {house.execpt_service_times &&
            house.execpt_service_times.length > 0 && (
              <>
                <View style={styles.divider} />
                <GeistText weight={600} style={styles.subsectionTitle}>
                  Исключения по дням недели
                </GeistText>
                <View style={styles.exceptionsGrid}>
                  {house.execpt_service_times.map((exception, index) => (
                    <View
                      key={exception.id || index}
                      style={styles.exceptionCard}
                    >
                      <View style={styles.exceptionHeader}>
                        <GeistText weight={600} style={styles.exceptionDay}>
                          {DAYS_OF_WEEK[exception.day - 1]}
                        </GeistText>
                        <Ionicons
                          name="close-circle"
                          size={16}
                          color="#EF4444"
                        />
                      </View>
                      <GeistText weight={400} style={styles.exceptionTime}>
                        {exception.time_from} - {exception.time_to}
                      </GeistText>
                    </View>
                  ))}
                </View>
              </>
            )}
        </View>
      )}

      {/* Tariff */}
      {canViewFullInfo && house.house_tariff && (
        <View style={styles.card}>
          <GeistText weight={600} style={styles.sectionTitle}>
            Тарифная информация
          </GeistText>

          {organization && (
            <View style={styles.infoRow}>
              <View style={styles.infoLeft}>
                <Ionicons name="business-outline" size={18} color="#52525B" />
                <GeistText weight={400} style={styles.infoLabel}>
                  Организация
                </GeistText>
              </View>
              <GeistText weight={600} style={styles.infoValue}>
                {organization.name}
              </GeistText>
            </View>
          )}

          {branch && (
            <View
              style={[styles.infoRow, organization && styles.infoRowWithBorder]}
            >
              <View style={styles.infoLeft}>
                <Ionicons name="git-branch-outline" size={18} color="#52525B" />
                <GeistText weight={400} style={styles.infoLabel}>
                  Договор с
                </GeistText>
              </View>
              <GeistText weight={600} style={styles.infoValue}>
                {branch.name}
              </GeistText>
            </View>
          )}

          <View
            style={[
              styles.infoRow,
              (organization || branch) && styles.infoRowWithBorder,
            ]}
          >
            <View style={styles.infoLeft}>
              <Ionicons name="calendar-outline" size={18} color="#52525B" />
              <GeistText weight={400} style={styles.infoLabel}>
                Период обслуживания
              </GeistText>
            </View>
            <View style={{ flexDirection: 'column', alignItems: 'flex-end' }}>
              <GeistText weight={600} style={styles.infoValue}>
                С{' '}
                {splitDatetime(house.house_tariff.date_maintenance_from).date}
              </GeistText>
              {!isMaintenanceEndOpenEnded(
                house.house_tariff.date_maintenance_to
              ) && (
                <GeistText weight={600} style={styles.infoValue}>
                  По{' '}
                  {
                    splitDatetime(house.house_tariff.date_maintenance_to)
                      .date
                  }
                </GeistText>
              )}
            </View>
          </View>
        </View>
      )}

      {/* Note */}
      {house.note && (
        <View style={styles.card}>
          <GeistText weight={600} style={styles.sectionTitle}>
            Примечание
          </GeistText>
          <GeistText weight={400} style={styles.noteText}>
            {house.note}
          </GeistText>
        </View>
      )}

      {/* Extra */}
      {equipmentRows.length > 0 && (
        <View style={styles.card}>
          <GeistText weight={600} style={styles.sectionTitle}>
            Прочее
          </GeistText>
          <View style={styles.table}>
            {equipmentRows.map((item, index) => (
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
  addressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  addressMain: {
    flexDirection: 'row',
    flex: 1,
    marginRight: 12,
  },
  iconContainer: {
    marginTop: 2,
  },
  addressTexts: {
    marginLeft: 10,
    flex: 1,
  },
  addressStreet: {
    fontSize: 17,
    color: '#18181B',
    lineHeight: 24,
  },
  addressCity: {
    fontSize: 14,
    color: '#52525B',
    lineHeight: 20,
    marginTop: 2,
  },
  addressType: {
    fontSize: 13,
    color: '#71717A',
    lineHeight: 18,
    marginTop: 2,
  },
  commercialBadge: {
    backgroundColor: '#FF9500',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  commercialText: {
    fontSize: 13,
    color: '#FFFFFF',
  },
  divider: {
    height: 1,
    backgroundColor: '#F1F1F1',
    marginVertical: 14,
  },
  fullAddress: {
    fontSize: 14,
    color: '#27272A',
    lineHeight: 20,
  },
  mapButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  mapButtonText: {
    fontSize: 15,
    color: '#18181B',
    flex: 1,
    marginLeft: 10,
  },
  sectionTitle: {
    fontSize: 17,
    color: '#18181B',
    marginBottom: 16,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  statItem: {
    flex: 1,
    minWidth: '45%',
    backgroundColor: '#FAFAFA',
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#F4F4F5',
    alignItems: 'center',
  },
  statLabel: {
    fontSize: 13,
    color: '#71717A',
    marginTop: 6,
    marginBottom: 4,
  },
  statValue: {
    fontSize: 18,
    color: '#18181B',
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
  infoLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 12,
  },
  infoLabel: {
    fontSize: 14,
    color: '#52525B',
    marginLeft: 8,
  },
  infoValue: {
    fontSize: 14,
    color: '#18181B',
    textAlign: 'right',
  },
  scheduleItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
  },
  scheduleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 12,
  },
  scheduleLabel: {
    fontSize: 14,
    color: '#52525B',
    marginLeft: 8,
  },
  subsectionTitle: {
    fontSize: 15,
    color: '#18181B',
    marginBottom: 12,
    marginTop: 4,
  },
  exceptionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  exceptionCard: {
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FEE2E2',
    minWidth: 90,
  },
  exceptionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  exceptionDay: {
    fontSize: 13,
    color: '#991B1B',
  },
  exceptionTime: {
    fontSize: 12,
    color: '#DC2626',
  },
  tariffPriceContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#F0FDF4',
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#BBF7D0',
  },
  tariffPriceLabel: {
    fontSize: 14,
    color: '#166534',
  },
  tariffPrice: {
    fontSize: 20,
    color: '#15803D',
  },
  noteText: {
    fontSize: 15,
    color: '#27272A',
    lineHeight: 22,
  },
  complexRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 2,
  },
  complexLabel: {
    fontSize: 14,
    color: '#52525B',
    marginLeft: 8,
    flex: 1,
  },
  complexValue: {
    fontSize: 14,
    color: '#18181B',
    textAlign: 'right',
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
    flex: 2,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  tableCellText: {
    fontSize: 14,
    color: '#18181B',
  },
});

export default ViewHouseInfo;
