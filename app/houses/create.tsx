import { Ionicons } from '@expo/vector-icons';
import useSWRNative from '@nandorojo/swr-react-native';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Alert, StyleSheet, TouchableOpacity, View } from 'react-native';

import { GeistText } from '@/components/GeistText';
import { FormActions } from '@/components/formComponents';
import { useUser } from '@/context/currentUser';
import { fetcherWithToken } from '@/lib/fetcher';
import { generateLocalId } from '@/lib/uuid';
import { getDb } from '@/db/client';
import { createOrganizationsRepository } from '@/db/repositories/organizationsRepository';
import { isOpenEndedTariff } from '@/db/repositories/houseMappers';
import { buildFullAddress } from '@/lib/houses';
import { queueOperation } from '@/sync/queueOperation';

// Import step components (to be created)
import HouseInfoStep from '@/components/houses/createHouseSteps/HouseInfoStep';
import HouseOrganizationStep from '@/components/houses/createHouseSteps/HouseOrganizationStep';
import HouseReviewStep from '@/components/houses/createHouseSteps/HouseReviewStep';
import HouseTariffStep from '@/components/houses/createHouseSteps/HouseTariffStep';
import HouseTechnicalStep from '@/components/houses/createHouseSteps/HouseTechnicalStep';
import { useDeduplicatedSchedules } from '@/hooks/useDeduplicatedSchedules';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

interface HouseInfo {
  city: string;
  region: string;
  area: string;
  complex: string;
  street: string;
  number: string;
  building: string;
  frame: string;
  count_entrance: string;
  count_floor: string;
  count_apartment: string;
  intercom_code: string;
  key_location: string;
  note: string;
  maintenance_from: string; // HH:MM
  maintenance_to: string; // HH:MM
  square: string;
  exceptServiceTime: ExceptServiceTime[];
  houseTariff: HouseTariffCreate;
  address_type_id: string;
  commercial: boolean;
}

interface HouseOrganization {
  address: string;
  phones: string[];
  schedule_id: string;
  employees: string[]; // Array of employee IDs
}

interface HouseOther {
  barrier: boolean;
  barrier_not: string | null;
  basement: boolean;
  basement_not: string | null;
  technical_floor: boolean;
  technical_floor_not: string | null;
  vru: string | null;
  dhw: string | null;
  cws: string | null;
  heating_unit: string | null;
  pump: string | null;
  resource_organizations: string[]; // Array of resource org IDs
}

interface HouseFormData {
  info: HouseInfo;
  organization: HouseOrganization;
  other: HouseOther;
}

interface FormErrors {
  [key: string]: string[] | FormErrors;
}

const STEPS = [
  { id: 'info', title: 'Основная информация', component: HouseInfoStep },
  { id: 'tariff', title: 'Тариф', component: HouseTariffStep },
  {
    id: 'organization',
    title: 'Организация',
    component: HouseOrganizationStep,
  },
  {
    id: 'technical',
    title: 'Технические данные',
    component: HouseTechnicalStep,
  },
  { id: 'review', title: 'Проверка', component: HouseReviewStep },
];

const CreateHouseScreen = () => {
  const { user, token } = useUser();
  const router = useRouter();
  const [currentStep, setCurrentStep] = useState(0);
  const [isCreating, setIsCreating] = useState(false);
  const insets = useSafeAreaInsets();

  // Initialize form data with empty values
  const [formData, setFormData] = useState<HouseFormData>({
    info: {
      city: '',
      region: '',
      area: '',
      complex: '',
      street: '',
      number: '',
      building: '',
      frame: '',
      count_entrance: '',
      count_floor: '',
      count_apartment: '',
      intercom_code: '',
      key_location: '',
      note: '',
      maintenance_from: '',
      maintenance_to: '',
      square: '',
      exceptServiceTime: [],
      houseTariff: {
        branch_id: '',
        organization_id: '',
        date_maintenance_from: '',
        date_maintenance_to: '',
        rate: false,
        sum_rate: '',
      },
      address_type_id: '',
      commercial: false,
    },
    organization: {
      address: '',
      phones: [''],
      schedule_id: '',
      employees: [],
    },
    other: {
      barrier: false,
      barrier_not: '',
      basement: false,
      basement_not: '',
      technical_floor: false,
      technical_floor_not: '',
      vru: '',
      dhw: '',
      cws: '',
      heating_unit: '',
      pump: '',
      resource_organizations: [],
    },
  });

  const [errors, setErrors] = useState<FormErrors>({});

  // Fetch reference data
  const { data: addressTypes, isLoading: addressTypesLoading } = useSWRNative<
    AddressType[]
  >(
    user && token
      ? [`${process.env.EXPO_PUBLIC_API_URL}/address-types`, token]
      : null,
    ([url, token]) => fetcherWithToken(url, token),
  );

  const { data: branches, isLoading: branchesLoading } = useSWRNative<Branch[]>(
    user && token
      ? [`${process.env.EXPO_PUBLIC_API_URL}/branches`, token]
      : null,
    ([url, token]) => fetcherWithToken(url, token),
  );

  const { data: organizations, isLoading: organizationsLoading } = useSWRNative<
    Organization[]
  >(
    user && token
      ? [`${process.env.EXPO_PUBLIC_API_URL}/organizations`, token]
      : null,
    ([url, token]) => fetcherWithToken(url, token),
  );

  const { schedules, schedulesLoading } = useDeduplicatedSchedules();

  const { data: resourceOrganizations, isLoading: resourceOrgsLoading } =
    useSWRNative<ResourceOrganization[]>(
      user && token
        ? [`${process.env.EXPO_PUBLIC_API_URL}/resource-organizations`, token]
        : null,
      ([url, token]) => fetcherWithToken(url, token),
    );

  // Fetch employees for selected organization
  const selectedOrgId = formData.info.houseTariff.organization_id;
  const { data: employees, isLoading: employeesLoading } = useSWRNative<
    Employee[]
  >(
    user && token && selectedOrgId
      ? [
          `${process.env.EXPO_PUBLIC_API_URL}/organizations/${selectedOrgId}/employees`,
          token,
        ]
      : null,
    ([url, token]) => fetcherWithToken(url, token),
  );

  // Update form data
  const updateFormData = (section: string, data: Partial<any>) => {
    setFormData((prev) => ({
      ...prev,
      [section]: {
        ...prev[section as keyof HouseFormData],
        ...data,
      },
    }));
    // Only clear errors for the updated fields
    if (errors[section]) {
      setErrors((prev) => {
        const newErrors = { ...prev };
        if (
          typeof newErrors[section] === 'object' &&
          newErrors[section] !== null
        ) {
          const sectionErrors = {
            ...(newErrors[section] as { [key: string]: any }),
          };
          Object.keys(data).forEach((field) => {
            delete sectionErrors[field];
          });
          // If no errors left in section, remove the section error
          if (Object.keys(sectionErrors).length === 0) {
            delete newErrors[section];
          } else {
            newErrors[section] = sectionErrors;
          }
        } else {
          delete newErrors[section];
        }
        return newErrors;
      });
    }
  };

  // Validation helpers
  const validateCurrentStep = (): boolean => {
    const newErrors: FormErrors = {};

    switch (currentStep) {
      case 0: // Info step
        const infoRequired = [
          'city',
          'street',
          'number',
          'maintenance_from',
          'maintenance_to',
          'address_type_id',
        ];
        infoRequired.forEach((field) => {
          if (!formData.info[field as keyof HouseInfo]?.toString().trim()) {
            if (!newErrors.info) newErrors.info = {};
            (newErrors.info as FormErrors)[field] = ['Обязательное поле.'];
          }
        });
        break;

      case 1: // Tariff step
        if (!formData.info.houseTariff.branch_id) {
          if (!newErrors.info) newErrors.info = {};
          (newErrors.info as FormErrors).houseTariff = {
            branch_id: ['Обязательное поле.'],
          };
        }
        if (!formData.info.houseTariff.organization_id) {
          if (!newErrors.info) newErrors.info = {};
          if (!(newErrors.info as FormErrors).houseTariff) {
            (newErrors.info as FormErrors).houseTariff = {};
          }
          (
            (newErrors.info as FormErrors).houseTariff as FormErrors
          ).organization_id = ['Обязательное поле.'];
        }
        break;

      case 2: // Organization step
        const filledPhones = formData.organization.phones.filter(
          (p) => p.trim().length > 0,
        );
        if (filledPhones.length === 0) {
          if (!newErrors.organization) newErrors.organization = {};
          (newErrors.organization as FormErrors).phones = [
            'Необходим хотя бы один телефон.',
          ];
        }
        if (!formData.organization.schedule_id) {
          if (!newErrors.organization) newErrors.organization = {};
          (newErrors.organization as FormErrors).schedule_id = [
            'Обязательное поле.',
          ];
        }
        break;

      case 3: // Technical step - all boolean fields are required but have defaults
        // No validation needed as booleans have default false values
        break;
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return false;
    }

    setErrors({});
    return true;
  };

  // Navigation
  const handleNext = () => {
    if (validateCurrentStep()) {
      if (currentStep < STEPS.length - 1) {
        setCurrentStep(currentStep + 1);
      }
    }
  };

  const handlePrevious = () => {
    if (currentStep > 0) {
      setCurrentStep(currentStep - 1);
      setErrors({}); // Clear errors when going back
    }
  };

  // Create house
  const handleCreate = async () => {
    if (!validateCurrentStep()) return;

    setIsCreating(true);
    try {
      const houseLocalId = generateLocalId();

      // Transform form data to API format
      const payload: any = {
        info: {
          ...formData.info,
          count_entrance: formData.info.count_entrance
            ? parseInt(formData.info.count_entrance)
            : null,
          count_floor: formData.info.count_floor
            ? parseInt(formData.info.count_floor)
            : null,
          count_apartment: formData.info.count_apartment
            ? parseInt(formData.info.count_apartment)
            : null,
          square: formData.info.square
            ? parseFloat(formData.info.square)
            : null,
          address_type_id: parseInt(formData.info.address_type_id),
          houseTariff: {
            branch_id: parseInt(formData.info.houseTariff.branch_id as string),
            organization_id: parseInt(
              formData.info.houseTariff.organization_id as string,
            ),
            date_maintenance_from:
              formData.info.houseTariff.date_maintenance_from || null,
            date_maintenance_to:
              formData.info.houseTariff.date_maintenance_to || null,
            rate: formData.info.houseTariff.rate,
            sum_rate: formData.info.houseTariff.sum_rate
              ? parseFloat(formData.info.houseTariff.sum_rate)
              : null,
          },
        },
        organization: {
          ...formData.organization,
          phones: formData.organization.phones.filter(
            (p) => p.trim().length > 0,
          ),
          schedule_id: parseInt(formData.organization.schedule_id),
          // Real server ids, not local_ids: this dropdown only ever offers
          // already-synced employees (a direct fetch against
          // /organizations/{id}/employees, not sourced from local SQLite),
          // so there is no local_id to substitute here — leave as-is.
          employees: formData.organization.employees.map((e) => parseInt(e)),
        },
        other: {
          ...formData.other,
          resource_organizations: formData.other.resource_organizations.map(
            (r) => parseInt(r),
          ),
        },
      };

      // This screen's organization dropdown (`organizations` above, loaded
      // via a direct useSWRNative fetch against .../organizations) is raw
      // server data — a { id, name } shape with no local_id, same situation
      // as the employees field above. Resolve the local_id for the
      // *selected* organization ourselves, keyed by the server_id the
      // dropdown gave us, and swap it into the payload before sending.
      const db = await getDb();
      const organizationLocalId = await createOrganizationsRepository(
        db,
      ).getLocalIdByServerId(
        parseInt(formData.info.houseTariff.organization_id as string, 10),
      );

      // organization_id is required by this screen's own step-1 (case 1 in
      // validateCurrentStep) client validation, so organizationLocalId
      // should in practice always resolve — the fallback below only matters
      // for the rare case where the dropdown (live server fetch) shows an
      // organization created moments ago that this device's local SQLite
      // hasn't synced yet. Falling back to the raw parsed-integer id is
      // fine for this specific field even though it isn't a local_id —
      // pushQueue's substitution only touches text matching a local_id
      // string, so a plain integer here passes through untouched and
      // reaches the server as-is. It only avoids sending a broken
      // reference; it does not fix the underlying "not synced locally yet"
      // problem for this organization.
      const requestPayload = {
        ...payload,
        info: {
          ...payload.info,
          houseTariff: {
            ...payload.info.houseTariff,
            organization_id:
              organizationLocalId ?? payload.info.houseTariff.organization_id,
          },
        },
      };

      // Best-effort local approximation of what the server computes for
      // full_address (geocoding-derived — this client has no way to
      // reproduce it), built with the same buildFullAddress helper (lib/
      // houses.ts) that HouseReviewStep uses for its display, so the two can
      // never drift apart. lat/long have no local equivalent at all (no
      // on-device geocoding), so they're stored as empty strings. This is a
      // known, accepted gap for now — same shape as the
      // employees-reassignment gap documented in EditOrganization.tsx (Task
      // 18): there's no pull-refresh yet in this plan to correct these
      // fields once the create syncs, so the real values only reach this
      // device once that capability exists.
      // houses.full_address is NOT NULL (db/migrations/001_initial.ts), so
      // the null buildFullAddress returns for an all-empty address (used by
      // HouseReviewStep's display, where null means "show the empty-value
      // icon") is coerced to '' here to satisfy that constraint.
      const fullAddress =
        buildFullAddress({
          city: formData.info.city,
          street: formData.info.street,
          number: formData.info.number,
          frame: formData.info.frame,
          building: formData.info.building,
        }) ?? '';

      await queueOperation({
        primaryEntity: { type: 'house', localId: houseLocalId },
        affectedEntities: [
          { type: 'house', localId: houseLocalId },
          ...(organizationLocalId
            ? [
                {
                  type: 'organization' as const,
                  localId: organizationLocalId,
                },
              ]
            : []),
        ],
        method: 'POST',
        endpointTemplate: '/houses',
        body: requestPayload,
        applyLocally: async (db) => {
          // Column set mirrors houseDetailToRow (db/repositories/
          // houseMappers.ts) wherever a server-shaped equivalent exists,
          // built directly from formData/payload instead — houseDetailToRow
          // itself can't be used here since it expects a full server-shaped
          // HouseDetailed, which doesn't exist yet at creation time.
          const houseRow: Record<string, unknown> = {
            local_id: houseLocalId,
            server_id: null,
            city: formData.info.city,
            street: formData.info.street,
            number: formData.info.number,
            full_address: fullAddress,
            region: formData.info.region.trim() || null,
            area: formData.info.area.trim() || null,
            complex: formData.info.complex.trim() || null,
            frame: formData.info.frame.trim() || null,
            building: formData.info.building.trim() || null,
            count_entrance: payload.info.count_entrance,
            count_floor: payload.info.count_floor,
            count_apartment: payload.info.count_apartment,
            // houses.square is TEXT (db/migrations/001_initial.ts), unlike
            // the parsed-float payload.info.square sent to the server above
            // — keep the raw string here.
            square: formData.info.square.trim() || null,
            intercom_code: formData.info.intercom_code.trim() || null,
            key_location: formData.info.key_location.trim() || null,
            maintenance_from: formData.info.maintenance_from,
            maintenance_to: formData.info.maintenance_to,
            lat: '',
            long: '',
            organization_local_id: organizationLocalId,
            address_type_id: payload.info.address_type_id,
            commercial: formData.info.commercial ? 1 : 0,
            note: formData.info.note.trim() || null,
            created_at: null,
            server_updated_at: null,
            deleted_at: null,
            // Not present on this screen's HouseOther form at all (this
            // create screen never collects exist_time/arrival_time) — no
            // data to store yet.
            exist_time: null,
            arrival_time: null,
            barrier: formData.other.barrier ? 1 : 0,
            basement: formData.other.basement ? 1 : 0,
            technical_floor: formData.other.technical_floor ? 1 : 0,
            vru: formData.other.vru?.trim() || null,
            dhw: formData.other.dhw?.trim() || null,
            cws: formData.other.cws?.trim() || null,
            heating_unit: formData.other.heating_unit?.trim() || null,
            pump: formData.other.pump?.trim() || null,
            dirty: 1,
          };
          const houseColumns = Object.keys(houseRow);

          await db.runAsync(
            `INSERT INTO houses (${houseColumns.join(', ')}) VALUES (${houseColumns.map(() => '?').join(', ')});`,
            houseColumns.map((c) => houseRow[c]),
          );

          await db.runAsync(
            'INSERT INTO house_tariffs (house_local_id, server_id, branch_id, organization_local_id, date_maintenance_from, date_maintenance_to, rate, sum_rate, open_ended) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);',
            [
              houseLocalId,
              null,
              payload.info.houseTariff.branch_id,
              organizationLocalId,
              payload.info.houseTariff.date_maintenance_from,
              payload.info.houseTariff.date_maintenance_to,
              formData.info.houseTariff.rate ? 1 : 0,
              formData.info.houseTariff.sum_rate?.trim() || null,
              isOpenEndedTariff(payload.info.houseTariff) ? 1 : 0,
            ],
          );
        },
      });

      Alert.alert('Успешно', 'Дом создан успешно', [
        {
          text: 'OK',
          onPress: () => router.back(),
        },
      ]);
    } catch (err) {
      console.error('Error creating house:', err);
      Alert.alert('Ошибка', 'Произошла ошибка при создании дома');
    } finally {
      setIsCreating(false);
    }
  };

  const handleCancel = () => {
    if (currentStep === 0) {
      Alert.alert('Отменить создание?', 'Все введенные данные будут потеряны', [
        { text: 'Продолжить', style: 'cancel' },
        {
          text: 'Отменить',
          style: 'destructive',
          onPress: () => router.back(),
        },
      ]);
    } else {
      handlePrevious();
    }
  };

  // Reference data for child components
  const referenceData = {
    addressTypes: addressTypes || [],
    branches: branches || [],
    organizations: organizations || [],
    schedules: schedules || [],
    resourceOrganizations: resourceOrganizations || [],
    employees: employees || [],
    loading: {
      addressTypes: addressTypesLoading,
      branches: branchesLoading,
      organizations: organizationsLoading,
      schedules: schedulesLoading,
      resourceOrganizations: resourceOrgsLoading,
      employees: employeesLoading,
    },
  };

  const CurrentStepComponent = STEPS[currentStep].component;

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={handleCancel} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#007AFF" />
        </TouchableOpacity>
        <GeistText weight={600} style={styles.headerTitle}>
          Создать дом
        </GeistText>
        <View style={styles.headerSpacer} />
      </View>

      {/* Step content */}
      <KeyboardAwareScrollView
        style={styles.stepContent}
        contentContainerStyle={styles.stepContentContainer}
        showsVerticalScrollIndicator={false}
      >
        <CurrentStepComponent
          formData={formData}
          updateFormData={updateFormData}
          errors={errors}
          referenceData={referenceData}
        />

        <View style={{ height: 20 }} />
      </KeyboardAwareScrollView>

      {/* Navigation buttons */}
      <View style={[styles.navigationContainer]}>
        <FormActions
          onCancel={handleCancel}
          onSubmit={
            currentStep === STEPS.length - 1 ? handleCreate : handleNext
          }
          isSubmitting={isCreating}
          submitText={currentStep === STEPS.length - 1 ? 'Создать' : 'Далее'}
          cancelText={currentStep === 0 ? 'Отмена' : 'Назад'}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 16,
    paddingTop: 8,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5EA',
  },
  backButton: {
    padding: 8,
  },
  headerTitle: {
    fontSize: 17,
    color: '#000000',
  },
  headerSpacer: {
    width: 40,
  },
  stepIndicatorScroll: {
    backgroundColor: '#F9F9F9',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5EA',
    maxHeight: '10%',
  },
  stepIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    minWidth: '100%',
    maxHeight: 100,
  },
  stepItem: {
    alignItems: 'center',
    minWidth: 80,
  },
  stepCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#E5E5EA',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  stepCircleActive: {
    backgroundColor: '#007AFF',
  },
  stepCircleCompleted: {
    backgroundColor: '#34C759',
  },
  stepCircleDisabled: {
    backgroundColor: '#E5E5EA',
  },
  stepNumber: {
    fontSize: 14,
    color: '#8E8E93',
  },
  stepNumberActive: {
    color: '#FFFFFF',
  },
  stepTitle: {
    fontSize: 11,
    color: '#8E8E93',
    textAlign: 'center',
  },
  stepTitleActive: {
    color: '#007AFF',
  },
  stepConnector: {
    height: 2,
    backgroundColor: '#E5E5EA',
    width: 20,
    marginHorizontal: 8,
    marginBottom: 20,
  },
  stepContent: {
    flex: 1,
  },
  stepContentContainer: {
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  navigationContainer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E5E5EA',
  },
});

export default CreateHouseScreen;
