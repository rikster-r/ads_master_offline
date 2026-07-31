import { GeistText } from '@/components/GeistText';
import { useOrganizationDetails } from '@/hooks/useOrganizationDetails';
import { formatISODateForDisplay } from '@/utils/dates';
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

const ViewOrgInfo = () => {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { organization, branch, employees, houses, isLoading } =
    useOrganizationDetails(id);

  const callPhone = (phone: string) => {
    if (phone) Linking.openURL(`tel:${phone}`);
  };

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#18181B" />
      </View>
    );
  }

  if (!organization) return null;

  return (
    <ScrollView
      style={styles.scrollView}
      contentContainerStyle={[
        styles.scrollContent,
        { paddingBottom: insets.bottom + 110 },
      ]}
      showsVerticalScrollIndicator={false}
    >
      {/* Organization Name Card */}
      <View style={styles.card}>
        <View style={styles.orgHeader}>
          <View style={styles.iconContainer}>
            <Ionicons name="briefcase-outline" size={24} color="#007AFF" />
          </View>
          <View style={styles.orgTexts}>
            <GeistText weight={600} style={styles.orgName}>
              {organization.name}
            </GeistText>
            {organization.full_name && (
              <GeistText weight={400} style={styles.orgFullName}>
                {organization.full_name}
              </GeistText>
            )}
          </View>
        </View>

        {organization.address && (
          <>
            <View style={styles.divider} />
            <View style={styles.infoRow}>
              <View style={styles.infoLeft}>
                <Ionicons name="location-outline" size={18} color="#52525B" />
                <GeistText weight={400} style={styles.infoLabel}>
                  Адрес
                </GeistText>
              </View>
              <GeistText weight={600} style={styles.infoValue}>
                {organization.address}
              </GeistText>
            </View>
          </>
        )}
      </View>

      {/* Contact Information */}
      {organization.phones && organization.phones.length > 0 && (
        <View style={styles.card}>
          <GeistText weight={600} style={styles.sectionTitle}>
            Контактная информация
          </GeistText>
          {organization.phones.map((phone, index) => (
            <TouchableOpacity
              key={index}
              style={[styles.phoneRow, index > 0 && styles.phoneRowWithBorder]}
              onPress={() => callPhone(phone)}
            >
              <View style={styles.infoLeft}>
                <Ionicons name="call-outline" size={18} color="#52525B" />
                <GeistText weight={400} style={styles.infoLabel}>
                  Телефон {index + 1}
                </GeistText>
              </View>
              <GeistText
                weight={600}
                style={styles.phoneValue}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {phone}
              </GeistText>
              <Ionicons name="chevron-forward" size={18} color="#A1A1AA" />
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* Branch Information */}
      {branch && (
        <View style={styles.card}>
          <GeistText weight={600} style={styles.sectionTitle}>
            Филиал
          </GeistText>
          <View style={styles.infoRow}>
            <View style={styles.infoLeft}>
              <Ionicons name="git-branch-outline" size={18} color="#52525B" />
              <GeistText weight={400} style={styles.infoLabel}>
                Название филиала
              </GeistText>
            </View>
            <GeistText weight={600} style={styles.infoValue}>
              {branch.name}
            </GeistText>
          </View>
        </View>
      )}

      {/* Schedule */}
      <View style={styles.card}>
        <GeistText weight={600} style={styles.sectionTitle}>
          График обслуживания
        </GeistText>
        <View style={styles.scheduleItem}>
          <View style={styles.scheduleLeft}>
            <Ionicons name="time-outline" size={18} color="#52525B" />
            <GeistText weight={400} style={styles.scheduleLabel}>
              Обслуживаем с{' '}
              <GeistText weight={600}>{organization.time_from}</GeistText> по{' '}
              <GeistText weight={600}>{organization.time_end}</GeistText>
            </GeistText>
          </View>
        </View>
      </View>

      {/* Cooperation Period */}
      <View style={styles.card}>
        <GeistText weight={600} style={styles.sectionTitle}>
          Период сотрудничества
        </GeistText>
        <View style={styles.infoRow}>
          <View style={styles.infoLeft}>
            <Ionicons name="calendar-outline" size={18} color="#52525B" />
            <GeistText weight={400} style={styles.infoLabel}>
              Начало сотрудничества
            </GeistText>
          </View>
          <GeistText weight={600} style={styles.infoValue}>
            {formatISODateForDisplay(organization.start_cooperation)}
          </GeistText>
        </View>
        {organization.end_cooperation && (
          <View style={[styles.infoRow, styles.infoRowWithBorder]}>
            <View style={styles.infoLeft}>
              <Ionicons name="calendar-outline" size={18} color="#52525B" />
              <GeistText weight={400} style={styles.infoLabel}>
                Окончание сотрудничества
              </GeistText>
            </View>
            <GeistText weight={600} style={styles.infoValue}>
              {formatISODateForDisplay(organization.end_cooperation)}
            </GeistText>
          </View>
        )}
      </View>

      {/* Statistics */}
      <View style={styles.card}>
        <GeistText weight={600} style={styles.sectionTitle}>
          Статистика
        </GeistText>
        <View style={styles.statsGrid}>
          <View style={styles.statItem}>
            <Ionicons name="people-outline" size={20} color="#52525B" />
            <GeistText weight={400} style={styles.statLabel}>
              Сотрудники
            </GeistText>
            <GeistText weight={600} style={styles.statValue}>
              {employees.length}
            </GeistText>
          </View>
          <View style={styles.statItem}>
            <Ionicons name="home-outline" size={20} color="#52525B" />
            <GeistText weight={400} style={styles.statLabel}>
              Дома
            </GeistText>
            <GeistText weight={600} style={styles.statValue}>
              {houses.length}
            </GeistText>
          </View>
        </View>
      </View>

      {/* Note */}
      {organization.note && (
        <View style={styles.card}>
          <GeistText weight={600} style={styles.sectionTitle}>
            Примечание
          </GeistText>
          <GeistText weight={400} style={styles.noteText}>
            {organization.note}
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
  orgHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  iconContainer: {
    marginTop: 2,
  },
  orgTexts: {
    marginLeft: 12,
    flex: 1,
  },
  orgName: {
    fontSize: 19,
    color: '#18181B',
    lineHeight: 26,
  },
  orgFullName: {
    fontSize: 14,
    color: '#52525B',
    lineHeight: 20,
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: '#F1F1F1',
    marginVertical: 14,
  },
  sectionTitle: {
    fontSize: 17,
    color: '#18181B',
    marginBottom: 16,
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
    maxWidth: '50%',
  },
  phoneRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
  },
  phoneRowWithBorder: {
    borderTopWidth: 1,
    borderTopColor: '#F1F1F1',
    marginTop: 10,
  },
  phoneValue: {
    fontSize: 14,
    color: '#18181B',
    flex: 1,
    textAlign: 'right',
    marginRight: 8,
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
  scheduleValue: {
    fontSize: 14,
    color: '#18181B',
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
  noteText: {
    fontSize: 15,
    color: '#27272A',
    lineHeight: 22,
  },
});

export default ViewOrgInfo;
