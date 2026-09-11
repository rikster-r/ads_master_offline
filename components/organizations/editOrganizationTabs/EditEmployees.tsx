import CreateEmployeeBottomSheet from '@/components/employees/CreateEmployeeBottomSheet';
import EditEmployeeBottomSheet from '@/components/employees/EditEmployeeBottomSheet';
import { GeistText } from '@/components/GeistText';
import { useOrganizationDetails } from '@/hooks/useOrganizationDetails';
import { Ionicons } from '@expo/vector-icons';
import { BottomSheetModal } from '@gorhom/bottom-sheet';
import { useLocalSearchParams } from 'expo-router';
import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQueuedDelete } from '@/hooks/useQueuedDelete';

export const EditOrgEmployees = () => {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const [searchQuery, setSearchQuery] = useState('');
  const { employees, isLoading, mutateEmployees } = useOrganizationDetails(id);
  const bottomSheetRef = useRef<BottomSheetModal>(
    null,
  ) as React.RefObject<BottomSheetModal>;
  const editBottomSheetRef = useRef<BottomSheetModal>(
    null,
  ) as React.RefObject<BottomSheetModal>;
  const [selectedEmployee, setSelectedEmployee] = useState<
    (Employee & { local_id: string }) | null
  >(null);

  const { confirmDelete } = useQueuedDelete({
    entityType: 'employee',
    confirmTitle: 'Удалить сотрудника',
    confirmMessage: 'Вы уверены, что хотите удалить этого сотрудника?',
    failureMessage: 'Не удалось удалить сотрудника. Попробуйте снова.',
  });

  const filteredEmployees = useMemo(() => {
    if (!employees) return [];

    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase().trim();
      return employees.filter(
        (employee: Employee & { local_id: string }) =>
          employee.full_name.toLowerCase().includes(query) ||
          employee.position.toLowerCase().includes(query) ||
          employee.phone.toLowerCase().includes(query),
      );
    }

    return employees;
  }, [searchQuery, employees]);

  const callPhone = (phone: string) => {
    if (phone) Linking.openURL(`tel:${phone}`);
  };

  const handleDelete = (employeeLocalId: string) => {
    confirmDelete(() => {
      if (!employeeLocalId) throw new Error('Сотрудник не загружен');

      return {
        localId: employeeLocalId,
        endpointTemplate: `/employees/${employeeLocalId}`,
        applyLocally: async (db) => {
          // Employees are leaf entities — no child tables reference
          // them, so no cascade helper is needed here.
          await db.runAsync('DELETE FROM employees WHERE local_id = ?;', [
            employeeLocalId,
          ]);
        },
      };
    }, () => mutateEmployees());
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
          onPress={() => bottomSheetRef.current?.present()}
          activeOpacity={0.7}
        >
          <Ionicons name="add" size={24} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      {filteredEmployees.length > 0 ? (
        <View style={styles.card}>
          <GeistText weight={600} style={styles.sectionTitle}>
            Сотрудники ({filteredEmployees.length})
          </GeistText>
          {filteredEmployees.map((employee: Employee & { local_id: string }, index: number) => (
            <TouchableOpacity
              key={employee.local_id}
              style={[
                styles.employeeCard,
                index > 0 && styles.employeeCardWithBorder,
              ]}
              onPress={() => {
                setSelectedEmployee(employee);
                editBottomSheetRef.current?.present();
              }}
              activeOpacity={0.7}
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
                <TouchableOpacity
                  style={styles.iconButton}
                  onPress={(e) => {
                    e.stopPropagation();
                    handleDelete(employee.local_id);
                  }}
                  activeOpacity={0.7}
                >
                  <Ionicons name="trash-outline" size={16} color="#FF3B30" />
                </TouchableOpacity>
              </View>
              {employee.phone && (
                <TouchableOpacity
                  style={styles.employeePhone}
                  onPress={(e) => {
                    e.stopPropagation();
                    callPhone(employee.phone);
                  }}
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
            </TouchableOpacity>
          ))}
        </View>
      ) : (
        <View style={styles.emptyContainer}>
          <Ionicons name="people-outline" size={64} color="#D4D4D8" />
          <GeistText weight={600} style={styles.emptyText}>
            Сотрудники отсутствуют
          </GeistText>
          <GeistText weight={400} style={styles.emptySubtext}>
            Нажмите +, чтобы добавить сотрудника
          </GeistText>
        </View>
      )}

      {/* Create employee */}
      {bottomSheetRef && (
        <CreateEmployeeBottomSheet
          bottomSheetRef={bottomSheetRef}
          mutate={mutateEmployees}
          onClose={() => bottomSheetRef.current?.dismiss()}
        />
      )}

      {/* Edit employee */}
      {editBottomSheetRef && (
        <EditEmployeeBottomSheet
          bottomSheetRef={editBottomSheetRef}
          employee={selectedEmployee}
          mutate={mutateEmployees}
          onClose={() => editBottomSheetRef.current?.dismiss()}
        />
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
  iconButton: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F2F2F7',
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
  emptySubtext: {
    fontSize: 14,
    color: '#71717A',
    marginTop: 4,
  },
});
