import { useUser } from '@/context/currentUser';
import { useRequestActions } from '@/hooks/useRequestActions';
import { fetcherWithToken } from '@/lib/fetcher';
import useSWRNative from '@nandorojo/swr-react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Linking, StyleSheet, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import {
  activeExecutionStatuses,
  inWorkStatuses,
  statusConfig,
} from '../../constants/requests';

// Import components
import StatusModal from '@/components/modals/StatusConfirmationModal';
import RequestDetailsSkeleton from '@/components/requests/requestDetailsSections/RequestDetailsSkeleton';
import FilesSection from '../../components/requests/requestDetailsSections/FilesSection';
import {
  InfoRow,
  InfoSection,
} from '../../components/requests/requestDetailsSections/InfoSection';
import NotesSection from '../../components/requests/requestDetailsSections/NotesSection';
import WorkDoneSection from '../../components/requests/requestDetailsSections/WorkDoneSection';
import RequestHeader from '../../components/requests/RequestHeader';
import { getFullHouseAddress } from '@/lib/houses';
import { isAdmin, isUser, isViewer } from '@/lib/roles';
import { useStatusChangeModal } from '@/hooks/useStatusChangeModal';

const RequestDetailsPage = () => {
  const { id: requestId } = useLocalSearchParams();
  const { token, user, addToCurrentShift } = useUser();

  const {
    data: request,
    isLoading,
    mutate,
  } = useSWRNative<Request>(
    [`${process.env.EXPO_PUBLIC_API_URL}/requests/${requestId}`, token],
    ([url, token]) => fetcherWithToken(url, token),
  );

  const { data: allRequests } = useSWRNative<Request[]>(
    user && token
      ? [`${process.env.EXPO_PUBLIC_API_URL}/users/${user.id}/requests`, token]
      : null,
    ([url, token]) => fetcherWithToken(url, token),
  );

  const blockedByActiveRequest =
    !!user &&
    isUser(user) &&
    !!allRequests?.some(
      (r) =>
        activeExecutionStatuses.includes(r.status) &&
        r.id !== Number(requestId),
    );

  // Status change handling logic
  // 1. Handler for backend
  const {
    handleStatusChange,
    handleAddFile,
    handleWorkDoneChange,
    handleDeleteFiles,
  } = useRequestActions({
    request,
    requestId: Number(requestId),
    token: token || '',
    mutate,
  });
  // 2. Handler for shifts history
  const handleStatusChangeAndTrack = () => {
    if (user && isUser(user)) {
      addToCurrentShift(Number(requestId));
    }
    handleStatusChange();
  };
  // 3. Handler for modal confirmations
  const { modalVisible, modalConfig, handleStatusChangeWithConfirmation } =
    useStatusChangeModal({
      request,
      handleStatusChange: handleStatusChangeAndTrack,
      blockedByActiveRequest,
      onCompleted:
        user && isUser(user)
          ? () =>
              router.push({
                pathname: '/userRequests',
                params: { tab: 'Принятые' },
              })
          : undefined,
      onAccept:
        user && isUser(user)
          ? () =>
              router.push({
                pathname: '/userRequests',
                params: { tab: 'Новые' },
              })
          : undefined,
    });

  if (!user) return;

  const handleImagePress = (images: File[], index: number) => {
    router.push({
      pathname: '/(modals)/ImageViewer',
      params: {
        files: JSON.stringify(images),
        selectedIndex: index,
        requestId: String(requestId),
      },
    });
  };

  if (!request || isLoading) {
    return <RequestDetailsSkeleton />;
  }

  const currentStatusConfig = statusConfig[request.status];
  const nextStatusLabel = currentStatusConfig?.nextLabel;

  return (
    <View style={styles.container}>
      <RequestHeader
        request={request}
        nextStatusLabel={nextStatusLabel}
        onStatusChange={handleStatusChangeWithConfirmation}
        isActionBlocked={![...inWorkStatuses].includes(request.status)}
      />

      <KeyboardAwareScrollView
        style={styles.content}
        contentContainerStyle={styles.contentContainer}
        showsVerticalScrollIndicator={false}
        extraKeyboardSpace={150}
        bottomOffset={150}
        keyboardShouldPersistTaps="handled"
      >
        {/* Applicant Info */}
        {(request.applicant || request.applicant_phone) && (
          <InfoSection title="Заявитель">
            {request.applicant && (
              <InfoRow
                icon="person-outline"
                text={request.applicant}
                weight={500}
              />
            )}
            {request.applicant_phone && (
              <InfoRow
                icon="call-outline"
                text={request.applicant_phone}
                onPress={() =>
                  Linking.openURL(`tel:${request.applicant_phone}`)
                }
              />
            )}
          </InfoSection>
        )}

        {/* Customer Info */}
        {(request.customer || request.customer_phone) && (
          <InfoSection title="Клиент">
            {request.customer && (
              <InfoRow
                icon="person-outline"
                text={request.customer}
                weight={500}
              />
            )}

            {request.customer_phone && (
              <InfoRow
                icon="call-outline"
                text={request.customer_phone}
                onPress={() => Linking.openURL(`tel:${request.customer_phone}`)}
              />
            )}
          </InfoSection>
        )}

        {/* Address */}
        <InfoSection title="Адрес">
          <InfoRow
            icon="location-outline"
            text={
              request.house ? getFullHouseAddress(request) : 'Адрес не указан'
            }
          />
          {typeof request.house !== 'string' && request.house?.commercial && (
            <InfoRow icon="storefront-outline" text="Нежилое помещение" />
          )}
          {(request.entrance || request.floor) && (
            <InfoRow
              icon="business-outline"
              text={`${request.entrance ? `Подъезд ${request.entrance}` : ''}${
                request.entrance && request.floor ? ', ' : ''
              }${request.floor ? `Этаж ${request.floor}` : ''}`}
            />
          )}

          {typeof request.house !== 'string' && request.house?.complex && (
            <InfoRow
              icon="business-outline"
              text={`Жилой комплекс: ${request.house.complex}`}
            />
          )}
          {(request.intercom_code ||
            (typeof request.house !== 'string' &&
              request.house?.intercom_code)) && (
            <InfoRow
              icon="keypad-outline"
              text={`Код домофона: ${
                request.intercom_code ||
                (typeof request.house !== 'string'
                  ? request.house?.intercom_code
                  : '')
              }`}
            />
          )}
          {request.house && typeof request.house !== 'string' && (
            <InfoRow
              icon="home-outline"
              text="Подробнее о доме"
              weight={500}
              color="#2563EB"
              onPress={() =>
                router.push({
                  pathname: '/houses/[id]',
                  params: { id: String(request.house!.id) },
                })
              }
            />
          )}
        </InfoSection>

        {/* Organization */}
        {request.organization && (
          <InfoSection title="Организация">
            <InfoRow
              icon="business-outline"
              text={
                typeof request.organization === 'string'
                  ? request.organization
                  : request.organization.name
              }
            />
          </InfoSection>
        )}

        {/* Problem Details */}
        {request.problem_customer && (
          <InfoSection title="Описание проблемы">
            <InfoRow icon="business-outline" text={request.problem_customer} />
          </InfoSection>
        )}

        {/* Assigned Users */}
        {request.users && request.users.length > 0 && !isUser(user) && (
          <InfoSection title={`Исполнители (${request.users.length})`}>
            {request.users.map((user, index) => (
              <View key={index} style={index > 0 && styles.userRowBorder}>
                <InfoRow icon="person-outline" text={user} />
              </View>
            ))}
          </InfoSection>
        )}

        <NotesSection note={request.note || ''} />

        <WorkDoneSection
          workDone={request.work_done || ''}
          onWorkDoneChange={handleWorkDoneChange}
          editable={!isViewer(user)}
        />

        <FilesSection
          files={request.files}
          onAddFile={handleAddFile}
          onImagePress={handleImagePress}
          onDeleteFiles={handleDeleteFiles}
        />
      </KeyboardAwareScrollView>

      <StatusModal
        visible={modalVisible}
        title={modalConfig.title}
        message={modalConfig.message}
        confirmText={modalConfig.confirmText}
        cancelText={modalConfig.cancelText}
        onConfirm={modalConfig.onConfirm}
        onCancel={modalConfig.onCancel}
        icon={modalConfig.icon}
        iconColor={modalConfig.iconColor}
        confirmColor={modalConfig.confirmColor}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FCFCFD',
  },
  content: {
    flex: 1,
  },
  contentContainer: {
    flexGrow: 1,
    paddingBottom: 120,
  },
  userRowBorder: {
    borderTopWidth: 1,
    borderTopColor: '#F1F1F1',
    marginTop: 8,
    paddingTop: 16,
  },
});

export default RequestDetailsPage;
