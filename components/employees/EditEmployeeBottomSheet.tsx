import React, { useState } from 'react';
import { View, StyleSheet, Alert } from 'react-native';
import { BottomSheetModal } from '@gorhom/bottom-sheet';
import { LabeledInput, FormSection } from '../formComponents';
import BottomSheetForm from '../BottomSheetForm';
import { queueOperation } from '@/sync/queueOperation';

interface FormErrors {
  [key: string]: string[];
}

interface EmployeeFormData {
  name: string;
  phone: string;
}

type EmployeeWithLocalId = Employee & { local_id: string };

interface Props {
  bottomSheetRef: React.RefObject<BottomSheetModal>;
  employee: EmployeeWithLocalId | null;
  mutate: () => Promise<void>;
  onClose: () => void;
}

const EditEmployeeBottomSheet = ({
  bottomSheetRef,
  employee,
  onClose,
  mutate,
}: Props) => {
  const [formData, setFormData] = useState<EmployeeFormData>({
    name: '',
    phone: '',
  });
  const [errors, setErrors] = useState<FormErrors>({});
  const [isSaving, setIsSaving] = useState(false);
  const [prevEmployee, setPrevEmployee] = useState(employee);

  // Pre-fill the form when a new employee is passed in — done during render
  // (not in an effect) to avoid an extra render pass, see
  // react-hooks/set-state-in-effect.
  if (employee !== prevEmployee) {
    setPrevEmployee(employee);

    if (employee) {
      setFormData({
        name: employee.full_name,
        phone: employee.phone,
      });
      setErrors({});
    }
  }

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

  const handleSave = async () => {
    if (!employee) return;

    // Client-side validation
    const newErrors: FormErrors = {};

    const requiredFields: (keyof EmployeeFormData)[] = ['name', 'phone'];

    requiredFields.forEach((field) => {
      if (!formData[field] || !formData[field].toString().trim()) {
        newErrors[field] = ['Обязательное поле.'];
      }
    });

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setIsSaving(true);
    try {
      await queueOperation({
        primaryEntity: { type: 'employee', localId: employee.local_id },
        affectedEntities: [
          { type: 'employee', localId: employee.local_id },
        ],
        method: 'PUT',
        endpointTemplate: `/employees/${employee.local_id}`,
        body: { name: formData.name, phone: formData.phone },
        applyLocally: async (db) => {
          await db.runAsync(
            `UPDATE employees SET full_name = ?, phone = ?, dirty = 1 WHERE local_id = ?;`,
            [formData.name, formData.phone, employee.local_id],
          );
        },
      });

      await mutate();
      onClose();
    } catch (err: any) {
      Alert.alert('Ошибка', err.message || 'Не удалось изменить сотрудника.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDismiss = () => {
    setErrors({});
    onClose();
  };

  return (
    <BottomSheetForm
      sheetRef={bottomSheetRef}
      title="Изменить сотрудника"
      onDismiss={handleDismiss}
      handleFormSubmit={handleSave}
      isFormSubmitting={isSaving}
      submitText="Сохранить"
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
            label="Телефон*"
            value={formData.phone}
            onChangeText={(t) => updateField('phone', t)}
            placeholder="+7 (___) ___-__-__"
            error={errors.phone?.[0]}
          />
        </FormSection>
      </View>
    </BottomSheetForm>
  );
};

const styles = StyleSheet.create({
  formContainer: {},
});

export default EditEmployeeBottomSheet;
