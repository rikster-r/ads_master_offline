import { Ionicons } from '@expo/vector-icons';

export type StatusData = {
  label: string;
  color: string;
  backgroundColor: string;
  borderColor: string;
  icon: keyof typeof Ionicons.glyphMap;
  sentAPIStatus?: string | null; // value that gets sent to API to change status to next
  nextStatus: string | null; // status that follows after current
  nextLabel: string | null; // action name to change current status to next
};

export const statusConfig: Record<string, StatusData> = {
  Принята: {
    label: 'Принята',
    color: '#2563EB',
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
    icon: 'book-outline',
    sentAPIStatus: 'in_transit',
    nextStatus: 'В пути',
    nextLabel: 'Выехать на заявку',
  },
  'Отправлено исполнителю': {
    label: 'Новая заявка',
    color: '#D97706',
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    icon: 'paper-plane-outline',
    sentAPIStatus: 'accepted_by_executor',
    nextStatus: 'Принято исполнителем',
    nextLabel: 'Принять заявку',
  },
  'Принято исполнителем': {
    label: 'Принято',
    color: '#2563EB',
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
    icon: 'book-outline',
    sentAPIStatus: 'in_transit',
    nextStatus: 'В пути',
    nextLabel: 'Выехать на заявку',
  },
  'В пути': {
    label: 'В пути',
    color: '#0A7E5E',
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
    icon: 'construct-outline',
    sentAPIStatus: 'arrived',
    nextStatus: 'На исполнении',
    nextLabel: 'Прибыл',
  },
  Прибыл: {
    label: 'На исполнении',
    color: '#0A7E5E',
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
    icon: 'construct-outline',
    sentAPIStatus: 'completed',
    nextStatus: 'Выполнена',
    nextLabel: 'Заявка выполнена',
  },
  'На исполнении': {
    label: 'На исполнении',
    color: '#0A7E5E',
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
    icon: 'construct-outline',
    sentAPIStatus: 'completed',
    nextStatus: 'Выполнена',
    nextLabel: 'Заявка выполнена',
  },
  Выполнена: {
    label: 'Выполнена',
    color: '#4B5563',
    backgroundColor: '#F9FAFB',
    borderColor: '#D1D5DB',
    icon: 'checkmark-circle-outline',
    sentAPIStatus: null,
    nextStatus: null,
    nextLabel: null,
  },
  Отменена: {
    label: 'Отменена',
    color: '#DC2626',
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    icon: 'close-circle-outline',
    sentAPIStatus: null,
    nextStatus: null,
    nextLabel: null,
  },
  Закрыта: {
    label: 'Закрыта',
    color: '#71717A',
    backgroundColor: '#F4F4F5',
    borderColor: '#E4E4E7',
    icon: 'lock-closed-outline',
    sentAPIStatus: null,
    nextStatus: null,
    nextLabel: null,
  },
};

export const userStatusMap: Record<string, string[]> = {
  Новые: ['Отправлено исполнителю'],
  Принятые: ['Принято исполнителем', 'В пути', 'Прибыл', 'На исполнении'],
  Выполнена: ['Выполнена'],
};

// Maps admin tab labels to the `statuses[]` filter value accepted by GET /requests
export const adminStatusMap: Record<string, string> = {
  Новые: 'new',
  'На исполнении': 'accepted',
  Выполнена: 'completed',
  Отменена: 'cancelled',
};

export const inWorkStatuses: string[] = [
  'Отправлено исполнителю',
  'Принято исполнителем',
  'В пути',
  'Прибыл',
  'На исполнении',
];

// Statuses that mean the executor is actively on-site — only one request allowed at a time
export const activeExecutionStatuses: string[] = [
  'В пути',
  'Прибыл',
  'На исполнении',
];

export const priorityColors: Record<string, string> = {
  Высокий: '#C21818',
  Средний: '#B47D00',
  Низкий: '#0A7E5E',
};

export interface ModalConfig {
  title: string;
  message: string;
  confirmText: string;
  cancelText: string;
  icon: any;
  iconColor: string;
  confirmColor: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export const requestModalConfigs = {
  acceptRequest: {
    title: 'Принять заявку',
    message:
      'После нажатия кнопки оператор получит сообщение что вы приняли данную заявку.',
    confirmText: 'Принять',
    cancelText: 'Отмена',
    icon: 'book-outline' as const,
    iconColor: '#2563EB',
    confirmColor: '#2563EB',
  },

  blockAccept: {
    title: 'Действие заблокировано',
    message:
      'У вас уже есть заявка на исполнении (выехали или прибыли). Завершите её прежде чем менять статус другой заявки.',
    confirmText: 'Понятно',
    cancelText: '',
    icon: 'warning-outline',
    iconColor: '#DC2626',
    confirmColor: '#DC2626',
  },

  readyToDepart: {
    title: 'Подтверждение',
    message:
      'После нажатия вы должны незамедлительно выехать на заявку. Вы готовы?',
    confirmText: 'Готов',
    cancelText: 'Отмена',
    icon: 'car-outline' as const,
    iconColor: '#2563EB',
    confirmColor: '#2563EB',
  },

  onTheWay: {
    title: 'Отправляйтесь на заявку',
    message:
      'Отправляйтесь на заявку. Оператор и заявитель получит сообщение что вы находитесь в пути. После прибытия не забудьте нажать кнопку "Прибыл".',
    confirmText: 'Понятно',
    cancelText: '',
    icon: 'navigate-circle' as const,
    iconColor: '#0A7E5E',
    confirmColor: '#0A7E5E',
  },

  arrived: {
    title: 'Прибытие на заявку',
    message:
      'Отлично, вы прибыли на заявку. Теперь вы готовы приступить к выполнению. Не забудьте сделать фотовидеофиксацию причин аварии и результат своей работы.',
    confirmText: 'Приступить',
    cancelText: 'Отмена',
    icon: 'location' as const,
    iconColor: '#2563EB',
    confirmColor: '#2563EB',
  },

  missingFiles: {
    title: 'Требуется фото/видео',
    message:
      'Вы не прикрепили видео и фотографии. Заявка не может считаться выполненной. Вернитесь и сделайте фотовидеофиксацию причин аварии и результат своей работы.',
    confirmText: 'Понятно',
    cancelText: '',
    icon: 'camera-outline' as const,
    iconColor: '#DC2626',
    confirmColor: '#DC2626',
  },

  requestCompleted: {
    title: 'Заявка выполнена!',
    message: 'Оператор и заявитель получат сообщение о завершении работы.',
    confirmText: 'Выполнена',
    cancelText: '',
    icon: 'checkmark-circle-outline' as const,
    iconColor: '#0A7E5E',
    confirmColor: '#0A7E5E',
  },
};
