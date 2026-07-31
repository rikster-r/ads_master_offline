import { GeistText } from '@/components/GeistText';
import { useOrganizationDetails } from '@/hooks/useOrganizationDetails';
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

export const ViewOrgEmployees = () => {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { employees, isLoading, isEmployeesLoading } =
    useOrganizationDetails(id);

  const callPhone = (phone: string) => {
    if (phone) Linking.openURL(`tel:${phone}`);
  };

  if (isLoading || isEmployeesLoading) {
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
      {employees.length > 0 ? (
        <View style={styles.card}>
          <GeistText weight={600} style={styles.sectionTitle}>
            Сотрудники ({employees.length})
          </GeistText>
          {employees.map((employee, index) => (
            <View
              key={employee.id}
              style={[
                styles.employeeCard,
                index > 0 && styles.employeeCardWithBorder,
              ]}
            >
              <View style={styles.employeeHeader}>
                <View style={styles.employeeInfo}>
                  <GeistText weight={600} style={styles.employeeName}>
                    {employee.full_name}
                  </GeistText>
                  <GeistText weight={400} style={styles.employeePosition}>
                    {employee.position}
                  </GeistText>
                </View>
              </View>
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
          ))}
        </View>
      ) : (
        <View style={styles.emptyContainer}>
          <Ionicons name="people-outline" size={64} color="#D4D4D8" />
          <GeistText weight={600} style={styles.emptyText}>
            Сотрудники отсутствуют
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
  employeeCard: {
    paddingVertical: 4,
  },
  employeeCardWithBorder: {
    borderTopWidth: 1,
    borderTopColor: '#F1F1F1',
    marginTop: 12,
    paddingTop: 12,
  },
  employeeHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  employeeInfo: {
    flex: 1,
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
    marginTop: 4,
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
});
