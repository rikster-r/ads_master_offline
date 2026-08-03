import React, { useState } from 'react';
import { View, StyleSheet, Alert } from 'react-native';
import { BottomSheetModal } from '@gorhom/bottom-sheet';
import { LabeledInput, FormSection } from '../formComponents';
import BottomSheetForm from '../BottomSheetForm';
import { useLocalSearchParams } from 'expo-router';
import { generateLocalId } from '@/lib/uuid';
import { queueOperation } from '@/sync/queueOperation';

interface FormErrors {
  [key: string]: string[];
}

interface EmployeeFormData {
  name: string;
  position: string;
  phone: string;
  note: string;
}

interface Props {
  bottomSheetRef: React.RefObject<BottomSheetModal>;
  mutate: () => Promise<void>;
  onClose: () => void;
}

const AddEmployeeBottomSheet = ({ bottomSheetRef, onClose, mutate }: Props) => {
  const [formData, setFormData] = useState<EmployeeFormData>({
    name: '',
    position: '',
    phone: '',
    note: '',
  });
  const { id } = useLocalSearchParams<{ id: string }>();

  const [errors, setErrors] = useState<FormErrors>({});
  const [isCreating, setIsCreating] = useState(false);

  const updateField = <K extends keyof EmployeeFormData>(
    key: K,
    value: EmployeeFormData[K],
  ) => {
    setFormData((prev) => ({ ...prev, [key]: value }));
    // Clear error when field is modified
    if (errors[key]) {
      setErrors((prev) => {
        const newErrors = { ...prev };
        delete newErrors[key];
        return newErrors;
      });
    }
  };

  const resetForm = () => {
    setFormData({
      name: '',
      position: '',
      phone: '',
      note: '',
    });
    setErrors({});
  };

  const handleCreate = async () => {
    // Client-side validation
    const newErrors: FormErrors = {};

    const requiredFields: (keyof EmployeeFormData)[] = [
      'name',
      'position',
      'phone',
    ];

    requiredFields.forEach((field) => {
      if (!formData[field] || !formData[field].toString().trim()) {
        newErrors[field] = ['Обязательное поле.'];
      }
    });

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setIsCreating(true);
    try {
      const employeeLocalId = generateLocalId();

      // `id` here is the organization's route param (app/organizations/
      // [id].tsx, this bottom sheet is only reachable from there), which
      // after Chunk 2 is already the organization's local_id — not a server
      // id. Unlike Task 19/20, where the organization reference came from a
      // dropdown and had to be resolved from a server_id first, there is no
      // lookup to do here: `id` is used directly, both embedded in the
      // endpoint template and listed in affectedEntities so pushQueue can
      // resolve/block on it.
      await queueOperation({
        primaryEntity: { type: 'employee', localId: employeeLocalId },
        affectedEntities: [
          { type: 'employee', localId: employeeLocalId },
          { type: 'organization', localId: id },
        ],
        method: 'POST',
        endpointTemplate: `/organizations/${id}/employees`,
        body: formData,
        applyLocally: async (db) => {
          // Column set mirrors employeeToRow (db/repositories/
          // organizationMappers.ts) wherever a server-shaped equivalent
          // exists, built directly from formData instead — employeeToRow
          // itself can't be used here since it expects a full server-shaped
          // Employee, which doesn't exist yet at creation time.
          const employeeRow: Record<string, unknown> = {
            local_id: employeeLocalId,
            server_id: null,
            organization_local_id: id,
            full_name: formData.name,
            position: formData.position,
            phone: formData.phone,
            note: formData.note.trim() || null,
            dirty: 1,
          };
          const employeeColumns = Object.keys(employeeRow);

          await db.runAsync(
            `INSERT INTO employees (${employeeColumns.join(', ')}) VALUES (${employeeColumns.map(() => '?').join(', ')});`,
            employeeColumns.map((c) => employeeRow[c]),
          );
        },
      });

      // Do NOT add a refreshOrganizationFromServer (or similar) call here.
      // organizationsRepository.replaceEmployeesForOrganization does an
      // unconditional DELETE + reinsert-from-server-list for this
      // organization's employees; calling it before this employee has been
      // pushed would delete the row just inserted above.
      await mutate();
      resetForm();
      onClose();
    } catch (err: any) {
      Alert.alert('Ошибка', err.message || 'Не удалось добавить сотрудника.');
    } finally {
      setIsCreating(false);
    }
  };

  const handleDismiss = () => {
    resetForm();
    onClose();
  };

  return (
    <BottomSheetForm
      sheetRef={bottomSheetRef}
      title="Добавить сотрудника"
      onDismiss={handleDismiss}
      handleFormSubmit={handleCreate}
      isFormSubmitting={isCreating}
      submitText="Добавить"
      cancelText="Отмена"
    >
      <View style={styles.formContainer}>
        <FormSection title="Информация о сотруднике">
          <LabeledInput
            label="ФИО*"
            value={formData.name}
            onChangeText={(t) => updateField('name', t)}
            placeholder="Иванов Иван Иванович"
            error={errors.name?.[0]}
          />
          <LabeledInput
            label="Должность*"
            value={formData.position}
            onChangeText={(t) => updateField('position', t)}
            placeholder="Директор"
            error={errors.position?.[0]}
          />
          <LabeledInput
            label="Телефон*"
            value={formData.phone}
            onChangeText={(t) => updateField('phone', t)}
            placeholder="+7 (___) ___-__-__"
            error={errors.phone?.[0]}
          />
        </FormSection>

        <FormSection title="Дополнительно">
          <LabeledInput
            label="Примечание"
            value={formData.note}
            onChangeText={(t) => updateField('note', t)}
            placeholder="Дополнительная информация..."
            multiline
            numberOfLines={3}
          />
        </FormSection>
      </View>
    </BottomSheetForm>
  );
};

const styles = StyleSheet.create({
  formContainer: {},
});

export default AddEmployeeBottomSheet;
