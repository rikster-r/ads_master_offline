import { useState } from 'react';
import {
  ModalConfig,
  requestModalConfigs as modalConfigs,
} from '@/constants/requests';

interface UseStatusChangeModalProps {
  request: Request | undefined;
  handleStatusChange: () => void;
  blockedByActiveRequest?: boolean;
  onAccept?: () => void;
  onCompleted?: () => void;
}

export const useStatusChangeModal = ({
  request,
  handleStatusChange,
  blockedByActiveRequest = false,
  onAccept,
  onCompleted,
}: UseStatusChangeModalProps) => {
  const [modalVisible, setModalVisible] = useState(false);
  const [modalConfig, setModalConfig] = useState<ModalConfig>({
    title: '',
    message: '',
    confirmText: '',
    cancelText: '',
    icon: 'checkmark-circle',
    iconColor: '#0A7E5E',
    confirmColor: '#0A7E5E',
    onConfirm: () => {},
    onCancel: () => {},
  });

  const showModal = (config: Partial<ModalConfig>) => {
    setModalConfig((prev) => ({ ...prev, ...config }));
    setModalVisible(true);
  };

  const closeModal = () => {
    setModalVisible(false);
  };

  const handleStatusChangeWithConfirmation = () => {
    if (!request) return;

    const currentStatus = request.status;

    // Принятие новых заявок всегда разрешено.
    // Блокировка действует только на принятые заявки (выехать, прибыл, выполнена).
    if (blockedByActiveRequest && currentStatus !== 'Отправлено исполнителю') {
      showModal({
        ...modalConfigs.blockAccept,
        onConfirm: closeModal,
      });
      return;
    }

    // "Отправлено исполнителю" -> "Принято исполнителем"
    if (currentStatus === 'Отправлено исполнителю') {
      showModal({
        ...modalConfigs.acceptRequest,
        onConfirm: () => {
          closeModal();
          handleStatusChange();
          onAccept?.();
        },
        onCancel: closeModal,
      });
    }
    // "Принято исполнителем" -> "В пути"
    else if (currentStatus === 'Принято исполнителем') {
      showModal({
        ...modalConfigs.readyToDepart,
        onConfirm: () => {
          closeModal();
          handleStatusChange();

          setTimeout(() => {
            showModal({
              ...modalConfigs.onTheWay,
              onConfirm: closeModal,
              onCancel: closeModal,
            });
          }, 500);
        },
        onCancel: closeModal,
      });
    }
    // "В пути" -> "На исполнении"
    else if (currentStatus === 'В пути') {
      showModal({
        ...modalConfigs.arrived,
        onConfirm: () => {
          closeModal();
          handleStatusChange();
        },
        onCancel: closeModal,
      });
    }
    // "На исполнении" или "Прибыл" -> "Выполнена"
    else if (currentStatus === 'На исполнении' || currentStatus === 'Прибыл') {
      if (!request.files || request.files.length === 0) {
        showModal({
          ...modalConfigs.missingFiles,
          onConfirm: closeModal,
          onCancel: closeModal,
        });
      } else {
        showModal({
          ...modalConfigs.requestCompleted,
          onConfirm: () => {
            closeModal();
            handleStatusChange();
            onCompleted?.();
          },
          onCancel: closeModal,
        });
      }
    } else {
      handleStatusChange();
    }
  };

  return {
    modalVisible,
    modalConfig,
    handleStatusChangeWithConfirmation,
    closeModal,
  };
};
