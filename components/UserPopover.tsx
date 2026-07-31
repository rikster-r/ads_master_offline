import {
  Dimensions,
  Modal,
  StyleSheet,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GeistText } from '@/components/GeistText';

const { width: screenWidth } = Dimensions.get('window');

type Props = {
  visible: boolean;
  user: User | undefined;
  onClose: () => void;
  onLogout: () => void;
};

export const UserPopover: React.FC<Props> = ({
  visible,
  user,
  onClose,
  onLogout,
}) => {
  return (
    <Modal
      visible={visible}
      transparent={true}
      animationType="fade"
      onRequestClose={onClose}
    >
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.modalOverlay}>
          <TouchableWithoutFeedback onPress={() => {}}>
            <View style={styles.popover}>
              <View style={styles.popoverHeader}>
                <View style={styles.userAvatar}>
                  <Ionicons name="person" size={20} color="#52525B" />
                </View>
                <GeistText weight={600} style={styles.popoverTitle}>
                  Профиль
                </GeistText>
                <TouchableOpacity
                  style={styles.logoutIconButton}
                  onPress={onLogout}
                >
                  <Ionicons
                    name="log-out-outline"
                    size={20}
                    color="#C21818"
                  />
                </TouchableOpacity>
              </View>
              <View style={styles.popoverContent}>
                <View style={styles.userInfoItem}>
                  <GeistText weight={500} style={styles.userInfoLabel}>
                    ФИО
                  </GeistText>
                  <GeistText weight={400} style={styles.userInfoValue}>
                    {user?.name || 'Не указано'}
                  </GeistText>
                </View>
                <View style={styles.userInfoItem}>
                  <GeistText weight={500} style={styles.userInfoLabel}>
                    Телефон
                  </GeistText>
                  <GeistText weight={400} style={styles.userInfoValue}>
                    {user?.phone ?? 'Не указан'}
                  </GeistText>
                </View>
              </View>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
    paddingTop: 70,
    paddingRight: 10,
  },
  popover: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    minWidth: 280,
    maxWidth: screenWidth - 48,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 24,
    elevation: 4,
    borderWidth: 1,
    borderColor: '#E4E4E7',
  },
  popoverHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 20,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F1F1',
  },
  userAvatar: {
    width: 36,
    height: 36,
    borderRadius: 20,
    backgroundColor: '#F5F5F5',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  popoverTitle: {
    fontSize: 16,
    color: '#09090B',
    lineHeight: 24,
    flex: 1,
  },
  logoutIconButton: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  popoverContent: {
    padding: 20,
  },
  userInfoItem: {
    marginBottom: 16,
  },
  userInfoLabel: {
    fontSize: 13,
    color: '#71717A',
    lineHeight: 18,
    marginBottom: 4,
  },
  userInfoValue: {
    fontSize: 15,
    color: '#18181B',
    lineHeight: 22,
  },
});
