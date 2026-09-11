import React, { useState, useEffect } from 'react';
import {
  View,
  StyleSheet,
  Alert,
  ActivityIndicator,
  TouchableOpacity,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import {
  LabeledInput,
  LabeledDropdown,
  FormSection,
  FormActions,
  BareInput,
  MultiSelectField,
} from '@/components/formComponents';
import { GeistText } from '@/components/GeistText';
import { useHouseDetails } from '@/hooks/useHouseDetails';
import { useOrganizationDetails } from '@/hooks/useOrganizationDetails';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useDeduplicatedSchedules } from '@/hooks/useDeduplicatedSchedules';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { queueOperation } from '@/sync/queueOperation';

interface HouseOrganizationFormData {
  address: string;
  phones: string[];
  schedule_id: string;
  employees: string[];
}

type Props = {
  hasUnsavedChanges: boolean;
  setHasUnsavedChanges: (hasChanges: boolean) => void;
};

const EditHouseOrganization = ({ setHasUnsavedChanges }: Props) => {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { house, isLoading: houseLoading } = useHouseDetails(id);
  const insets = useSafeAreaInsets();

  // Get organization local_id from house
  const organizationId = house?.organization_local_id ?? '';

  // Fetch organization details
  const {
    organization,
    employees,
    isLoading: orgLoading,
  } = useOrganizationDetails(organizationId);
  const { schedules, schedulesLoading } = useDeduplicatedSchedules();

  const [formData, setFormData] = useState<HouseOrganizationFormData>({
    address: '',
    phones: [''],
    schedule_id: '',
    employees: [],
  });

  const [errors, setErrors] = useState<Record<string, any>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [prevOrganization, setPrevOrganization] = useState(organization);

  // Initialize form with organization data during render (not in an effect)
  // to avoid an extra render pass — see react-hooks/set-state-in-effect.
  if (organization !== prevOrganization) {
    setPrevOrganization(organization);

    if (organization) {
      setFormData({
        address: organization.address || '',
        phones:
          organization.phones && organization.phones.length > 0
            ? organization.phones
            : [''],
        schedule_id: organization.schedule_id?.toString() || '',
        employees: [], // Will be populated from house-specific employee assignments
      });
    }
  }

  useEffect(() => {
    if (organization) {
      setHasUnsavedChanges(false);
    }
  }, [organization, setHasUnsavedChanges]);

  const updateField = (field: keyof HouseOrganizationFormData, value: any) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    setHasUnsavedChanges(true);

    // Clear error for this field
    if (errors[field]) {
      setErrors((prev) => {
        const newErrors = { ...prev };
        delete newErrors[field];
        return newErrors;
      });
    }
  };

  const updatePhone = (index: number, value: string) => {
    const newPhones = [...formData.phones];
    newPhones[index] = value;
    updateField('phones', newPhones);
  };

  const addPhone = () => {
    updateField('phones', [...formData.phones, '']);
  };

  const removePhone = (index: number) => {
    if (formData.phones.length > 1) {
      const newPhones = formData.phones.filter((_, i) => i !== index);
      updateField('phones', newPhones);
    }
  };

  const handleSave = async () => {
    const validPhones = formData.phones.filter((p) => p.trim().length > 0);

    // Client-side validation
    const newErrors: Record<string, any> = {};
    const requiredFields = ['schedule_id'] as const;

    requiredFields.forEach((field) => {
      if (!formData[field]?.toString().trim()) {
        newErrors[field] = ['Обязательное поле'];
      }
    });

    if (validPhones.length === 0) {
      newErrors.phones = [['Обязательное поле.']];
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setIsSaving(true);

    try {
      if (!house || !organization) throw new Error('Дом или организация не загружены');

      const employeeLocalIds = formData.employees; // local_id strings, per the multi-select fix in this file's MultiSelectField options

      // primaryEntity is the organization being edited, NOT the house named in
      // endpointTemplate below — this is intentional. The organization is the
      // entity actually mutated by this request, but the URL is scoped by the
      // house it belongs to, so the two don't match textually. This composite
      // shape (primary entity != URL/body-referenced entity) is exactly what
      // pushQueue.ts's resolve/block logic is built to handle correctly for
      // non-POST operations — see the detailed comment there for why.
      await queueOperation({
        primaryEntity: { type: 'organization', localId: organization.local_id },
        affectedEntities: [
          { type: 'house', localId: house.local_id, ...(house.id ? { baseUpdatedAt: house.updated_at } : {}) },
          { type: 'organization', localId: organization.local_id },
          ...employeeLocalIds.map((localId) => ({ type: 'employee' as const, localId })),
        ],
        method: 'PUT',
        endpointTemplate: `/houses/${house.local_id}/organization`,
        body: {
          organization: {
            address: formData.address || null,
            phones: validPhones,
            schedule_id: parseInt(formData.schedule_id),
            employees: employeeLocalIds.length > 0 ? employeeLocalIds : null,
          },
        },
        applyLocally: async (db) => {
          // Only the organization's own scalar fields are applied locally here.
          // The `employees` reassignment in the body above is NOT reflected
          // locally — this operation doesn't touch the employees table, so the
          // local UI keeps showing the old assignments until this op actually
          // syncs to the server (there's no pull-refresh yet in this plan).
          // This is a known, accepted gap for this task specifically — do not
          // treat "relationship fields in the body don't need local handling"
          // as a general rule for future screens; check per-case.
          await db.runAsync(
            'UPDATE organizations SET address = ?, phones_json = ?, schedule_id = ?, dirty = 1 WHERE local_id = ?;',
            [
              formData.address || null,
              JSON.stringify(validPhones),
              parseInt(formData.schedule_id),
              organization.local_id,
            ],
          );
        },
      });

      Alert.alert('Успешно', 'Данные организации обновлены', [
        {
          text: 'OK',
          onPress: () => {
            setHasUnsavedChanges(false);
          },
        },
      ]);
    } catch (error) {
      console.error('Error saving house organization:', error);
      Alert.alert('Ошибка', 'Не удалось сохранить изменения');
    } finally {
      setIsSaving(false);
    }
  };

  const scheduleOptions =
    schedules?.map((schedule) => ({
      label: `${schedule.working}/${schedule.day_off} ${schedule.start_time}-${schedule.end_time}`,
      value: schedule.id.toString(),
    })) || [];

  if (houseLoading || orgLoading || schedulesLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#007AFF" />
        <GeistText style={styles.loadingText}>Загрузка...</GeistText>
      </View>
    );
  }

  if (!organization) {
    return (
      <View style={styles.card}>
        <GeistText weight={400} style={styles.emptyText}>
          Обслуживающая организация не назначена
        </GeistText>
      </View>
    );
  }

  return (
    <>
      <View style={[styles.container, { paddingBottom: insets.bottom + 80 }]}>
        <KeyboardAwareScrollView
          style={styles.scrollView}
          showsVerticalScrollIndicator={false}
        >
          <FormSection title="Данные организации">
            <GeistText
              weight={500}
              style={[styles.label, errors.phones && styles.labelError]}
            >
              Телефоны*
            </GeistText>

            <View style={{ gap: 12 }}>
              {formData.phones.map((phone, index) => {
                const phoneErrors = errors.phones?.[index];

                return (
                  <View key={index}>
                    <View style={styles.phoneRow}>
                      <BareInput
                        value={phone}
                        onChangeText={(t) => updatePhone(index, t)}
                        placeholder="+7 (___) ___-__-__"
                        keyboardType="phone-pad"
                        style={phoneErrors ? styles.inputError : undefined}
                      />

                      {formData.phones.length > 1 && (
                        <TouchableOpacity
                          onPress={() => removePhone(index)}
                          style={styles.removePhoneButton}
                        >
                          <Ionicons
                            name="close-outline"
                            size={24}
                            color="#FF3B30"
                          />
                        </TouchableOpacity>
                      )}
                    </View>

                    {phoneErrors && (
                      <GeistText style={styles.errorText}>
                        {phoneErrors[0]}
                      </GeistText>
                    )}
                  </View>
                );
              })}
            </View>

            <TouchableOpacity style={styles.addPhoneButton} onPress={addPhone}>
              <Ionicons name="add-circle-outline" size={20} color="#007AFF" />
              <GeistText weight={500} style={styles.addPhoneText}>
                Добавить телефон
              </GeistText>
            </TouchableOpacity>

            <LabeledInput
              label="Адрес"
              value={formData.address}
              onChangeText={(t) => updateField('address', t)}
              placeholder="г. Москва, ул. Центральная, д. 21"
              error={errors.address}
            />

            <LabeledDropdown
              label="График работы"
              value={formData.schedule_id}
              onChangeValue={(value) => updateField('schedule_id', value)}
              options={scheduleOptions}
              placeholder={schedulesLoading ? 'Загрузка...' : 'Выберите график'}
              error={errors.schedule_id}
            />
          </FormSection>

          <FormSection title="Сотрудники ОО">
            <MultiSelectField
              options={employees.map((e) => ({
                label: e.full_name,
                value: e.local_id,
              }))}
              selectedValues={formData.employees}
              onValueChange={(vals) => updateField('employees', vals)}
              loading={orgLoading}
              placeholder="Выберите сотрудников"
              emptyStateText="У данной организации нет сотрудников"
              error={errors.employees}
            />
          </FormSection>
        </KeyboardAwareScrollView>
      </View>
      <FormActions
        onCancel={() => router.back()}
        onSubmit={handleSave}
        isSubmitting={isSaving}
        submitText="Сохранить"
        cancelText="Отмена"
        stickToBottom={true}
      />
    </>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    paddingTop: 8,
  },
  card: {
    margin: 16,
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
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 16,
    color: '#8E8E93',
  },
  scrollView: {
    flex: 1,
    paddingHorizontal: 16,
  },
  sectionLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#000000',
    marginBottom: 4,
  },
  infoText: {
    fontSize: 13,
    color: '#8E8E93',
    marginBottom: 12,
    lineHeight: 18,
  },
  label: {
    fontSize: 14,
    color: '#3C3C43',
    marginBottom: 8,
  },
  labelError: {
    color: '#FF3B30',
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 12,
  },
  removePhoneButton: {
    paddingBottom: 12,
  },
  addPhoneButton: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 16,
  },
  addPhoneText: {
    fontSize: 16,
    color: '#007AFF',
    marginLeft: 8,
  },
  inputError: {
    borderColor: '#FF3B30',
    borderWidth: 1,
  },
  errorText: {
    fontSize: 12,
    color: '#FF3B30',
    marginTop: 4,
  },
  employeeContainer: {
    gap: 12,
  },
  employeeItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    backgroundColor: '#F9F9F9',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E5E5EA',
  },
  employeeInfo: {
    flex: 1,
    marginRight: 12,
  },
  employeeName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#000000',
    marginBottom: 4,
  },
  employeePosition: {
    fontSize: 13,
    color: '#8E8E93',
    marginBottom: 2,
  },
  employeePhone: {
    fontSize: 13,
    color: '#007AFF',
  },
  emptyText: {
    fontSize: 14,
    color: '#8E8E93',
    textAlign: 'center',
    paddingVertical: 20,
  },
  buttonContainer: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 24,
    marginBottom: 32,
  },
  button: {
    flex: 1,
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 8,
    backgroundColor: '#F2F2F7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButton: {
    backgroundColor: '#007AFF',
  },
  cancelButton: {
    fontSize: 16,
    fontWeight: '600',
    color: '#007AFF',
  },
  saveButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
  },
});

export default EditHouseOrganization;
