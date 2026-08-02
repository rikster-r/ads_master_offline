import { GeistText } from '@/components/GeistText';
import { useHouseDetails } from '@/hooks/useHouseDetails';
import { useOrganizationDetails } from '@/hooks/useOrganizationDetails';
import { useUser } from '@/context/currentUser';
import { isAdmin } from '@/lib/roles';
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

const ViewHouseOrganization = () => {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useUser();
  const admin = !!user && isAdmin(user);
  const insets = useSafeAreaInsets();
  const { house, isLoading: houseLoading } = useHouseDetails(id);

  const organizationLocalId = house?.organization_local_id ?? '';
  const {
    organization,
    employees,
    isLoading: orgLoading,
  } = useOrganizationDetails(organizationLocalId);

  const callPhone = (phone: string) => {
    if (phone) Linking.openURL(`tel:${phone}`);
  };

  if (houseLoading || (organizationLocalId && orgLoading)) {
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
        { paddingBottom: insets.bottom + (admin ? 110 : 32) },
      ]}
      showsVerticalScrollIndicator={false}
    >
      {!organization ? (
        <View style={styles.card}>
          <GeistText weight={400} style={styles.emptyText}>
            Обслуживающая организация не назначена
          </GeistText>
        </View>
      ) : (
        <>
          {/* Org header */}
          <View style={styles.card}>
            <View style={styles.orgHeader}>
              <View style={styles.iconContainer}>
                <Ionicons name="briefcase-outline" size={22} color="#007AFF" />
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

            {organization.time_from && organization.time_end && (
              <>
                <View style={styles.divider} />
                <View style={styles.infoRow}>
                  <View style={styles.infoLeft}>
                    <Ionicons name="time-outline" size={18} color="#52525B" />
                    <GeistText weight={400} style={styles.infoLabel}>
                      Рабочее время
                    </GeistText>
                  </View>
                  <GeistText weight={600} style={styles.infoValue}>
                    {organization.time_from} - {organization.time_end}
                  </GeistText>
                </View>
              </>
            )}
          </View>

          {/* Phones */}
          {organization.phones && organization.phones.length > 0 && (
            <View style={styles.card}>
              <GeistText weight={600} style={styles.sectionTitle}>
                Контакты
              </GeistText>
              {organization.phones.map((phone, index) => (
                <TouchableOpacity
                  key={index}
                  style={[
                    styles.infoRow,
                    index > 0 && styles.infoRowWithBorder,
                  ]}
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
                  >
                    {phone}
                  </GeistText>
                  <Ionicons name="chevron-forward" size={18} color="#A1A1AA" />
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* Employees */}
          <View style={styles.card}>
            <GeistText weight={600} style={styles.sectionTitle}>
              Сотрудники{employees.length > 0 ? ` (${employees.length})` : ''}
            </GeistText>
            {employees.length > 0 ? (
              employees.map((employee, index) => (
                <View
                  key={employee.id}
                  style={[
                    styles.employeeCard,
                    index > 0 && styles.employeeCardWithBorder,
                  ]}
                >
                  <GeistText weight={600} style={styles.employeeName}>
                    {employee.full_name}
                  </GeistText>
                  <GeistText weight={400} style={styles.employeePosition}>
                    {employee.position}
                  </GeistText>
                  {employee.phone && (
                    <TouchableOpacity
                      style={styles.employeePhone}
                      onPress={() => callPhone(employee.phone)}
                    >
                      <Ionicons name="call-outline" size={16} color="#52525B" />
                      <GeistText weight={500} style={styles.employeePhoneText}>
                        {employee.phone}
                      </GeistText>
                    </TouchableOpacity>
                  )}
                  {employee.note && (
                    <GeistText weight={400} style={styles.employeeNote}>
                      {employee.note}
                    </GeistText>
                  )}
                </View>
              ))
            ) : (
              <GeistText weight={400} style={styles.emptyText}>
                Сотрудники не назначены
              </GeistText>
            )}
          </View>
        </>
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
    marginLeft: 10,
    flex: 1,
  },
  orgName: {
    fontSize: 17,
    color: '#18181B',
    lineHeight: 24,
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
    maxWidth: '50%',
  },
  phoneValue: {
    fontSize: 14,
    color: '#18181B',
    flex: 1,
    textAlign: 'right',
    marginRight: 8,
  },
  employeeCard: {
    paddingVertical: 4,
  },
  employeeCardWithBorder: {
    borderTopWidth: 1,
    borderTopColor: '#F1F1F1',
    marginTop: 12,
    paddingTop: 12,
  },
  employeeName: {
    fontSize: 15,
    color: '#18181B',
    marginBottom: 2,
  },
  employeePosition: {
    fontSize: 13,
    color: '#71717A',
  },
  employeePhone: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F4F4F5',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    alignSelf: 'flex-start',
    marginTop: 6,
  },
  employeePhoneText: {
    fontSize: 13,
    color: '#18181B',
    marginLeft: 6,
  },
  employeeNote: {
    fontSize: 13,
    color: '#52525B',
    marginTop: 8,
    fontStyle: 'italic',
  },
  emptyText: {
    fontSize: 15,
    color: '#71717A',
    textAlign: 'center',
    paddingVertical: 8,
  },
});

export default ViewHouseOrganization;
