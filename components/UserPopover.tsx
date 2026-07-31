// import React, { useState } from 'react';
import {
  // Alert,
  Dimensions,
  Modal,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GeistText } from '@/components/GeistText';
// import * as Device from 'expo-device';
// import * as Notifications from 'expo-notifications';
// import * as Clipboard from 'expo-clipboard';

const { width: screenWidth } = Dimensions.get('window');

// async function getFCMToken(): Promise<string | null> {
//   if (!Device.isDevice) {
//     Alert.alert('Ошибка', 'FCM работает только на реальном устройстве');
//     return null;
//   }

//   const { status: existingStatus } = await Notifications.getPermissionsAsync();
//   let finalStatus = existingStatus;

//   if (existingStatus !== 'granted') {
//     const { status } = await Notifications.requestPermissionsAsync();
//     finalStatus = status;
//   }

//   if (finalStatus !== 'granted') {
//     Alert.alert('Ошибка', 'Нет разрешения на уведомления');
//     return null;
//   }

//   const token = await Notifications.getDevicePushTokenAsync();
//   return token.data;
// }

type Props = {
  visible: boolean;
  user: User | undefined;
  onClose: () => void;
  onLogout: () => void;
  shiftActive?: boolean;
  onEndShift?: () => void;
};

export const UserPopover: React.FC<Props> = ({
  visible,
  user,
  onClose,
  onLogout,
  shiftActive = true,
  onEndShift,
}) => {
  // const [fcmToken, setFcmToken] = useState<string | null>(null);
  // const [tokenModalVisible, setTokenModalVisible] = useState(false);
  // const [copied, setCopied] = useState(false);

  // const handleGetFCMToken = async () => {
  //   const token = await getFCMToken();
  //   if (token) {
  //     setFcmToken(token);
  //     setTokenModalVisible(true);
  //   }
  // };

  // const handleCopy = async () => {
  //   if (!fcmToken) return;
  //   await Clipboard.setStringAsync(fcmToken);
  //   setCopied(true);
  //   setTimeout(() => setCopied(false), 2000);
  // };

  return (
    <>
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
                  {/* <TouchableOpacity
                    style={styles.fcmIconButton}
                    onPress={handleGetFCMToken}
                  >
                    <Ionicons name="open-outline" size={18} color="#52525B" />
                  </TouchableOpacity> */}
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
                      {user?.role === 'Служебный транспорт'
                        ? 'Транспорт'
                        : 'ФИО'}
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
                  {onEndShift && (
                    <TouchableOpacity
                      style={[
                        styles.shiftButton,
                        !shiftActive && styles.shiftButtonStart,
                      ]}
                      onPress={onEndShift}
                    >
                      <GeistText
                        weight={600}
                        style={[
                          styles.shiftButtonText,
                          !shiftActive && styles.shiftButtonTextStart,
                        ]}
                      >
                        {shiftActive ? 'Закончить смену' : 'Начать смену'}
                      </GeistText>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      {/* Token Modal */}
      {/* <Modal
        visible={tokenModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setTokenModalVisible(false)}
      >
        <TouchableWithoutFeedback onPress={() => setTokenModalVisible(false)}>
          <View style={styles.tokenOverlay}>
            <TouchableWithoutFeedback onPress={() => {}}>
              <View style={styles.tokenModal}>
                <View style={styles.tokenModalHeader}>
                  <GeistText weight={600} style={styles.tokenModalTitle}>
                    FCM Token
                  </GeistText>
                  <TouchableOpacity onPress={() => setTokenModalVisible(false)}>
                    <Ionicons name="close" size={20} color="#71717A" />
                  </TouchableOpacity>
                </View>

                <ScrollView style={styles.tokenScroll} showsVerticalScrollIndicator={false}>
                  <GeistText weight={400} style={styles.tokenText} selectable>
                    {fcmToken}
                  </GeistText>
                </ScrollView>

                <TouchableOpacity
                  style={[styles.copyButton, copied && styles.copyButtonSuccess]}
                  onPress={handleCopy}
                >
                  <Ionicons
                    name={copied ? 'checkmark' : 'copy-outline'}
                    size={16}
                    color={copied ? '#16A34A' : '#52525B'}
                  />
                  <GeistText
                    weight={500}
                    style={[styles.copyButtonText, copied && styles.copyButtonTextSuccess]}
                  >
                    {copied ? 'Скопировано!' : 'Скопировать'}
                  </GeistText>
                </TouchableOpacity>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal> */}
    </>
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
  // fcmIconButton: {
  //   width: 32,
  //   height: 32,
  //   borderRadius: 8,
  //   backgroundColor: '#F4F4F5',
  //   borderWidth: 1,
  //   borderColor: '#E4E4E7',
  //   alignItems: 'center',
  //   justifyContent: 'center',
  //   marginRight: 8,
  // },
  shiftButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E4E4E7',
    backgroundColor: '#F9F9F9',
    marginTop: 4,
  },
  shiftButtonStart: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  shiftButtonText: {
    fontSize: 14,
    color: '#3F3F46',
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
  // Token modal
  // tokenOverlay: {
  //   flex: 1,
  //   backgroundColor: 'rgba(0, 0, 0, 0.4)',
  //   justifyContent: 'center',
  //   alignItems: 'center',
  //   padding: 24,
  // },
  // tokenModal: {
  //   backgroundColor: '#FFFFFF',
  //   borderRadius: 16,
  //   width: '100%',
  //   maxWidth: 400,
  //   padding: 20,
  //   borderWidth: 1,
  //   borderColor: '#E4E4E7',
  //   shadowColor: '#000',
  //   shadowOffset: { width: 0, height: 8 },
  //   shadowRadius: 24,
  //   elevation: 8,
  // },
  // tokenModalHeader: {
  //   flexDirection: 'row',
  //   justifyContent: 'space-between',
  //   alignItems: 'center',
  //   marginBottom: 16,
  // },
  // tokenModalTitle: {
  //   fontSize: 16,
  //   color: '#09090B',
  // },
  // tokenScroll: {
  //   maxHeight: 120,
  //   backgroundColor: '#F4F4F5',
  //   borderRadius: 8,
  //   padding: 12,
  //   marginBottom: 16,
  // },
  // tokenText: {
  //   fontSize: 12,
  //   color: '#3F3F46',
  //   lineHeight: 18,
  //   fontFamily: 'monospace',
  // },
  // copyButton: {
  //   flexDirection: 'row',
  //   alignItems: 'center',
  //   justifyContent: 'center',
  //   gap: 8,
  //   paddingVertical: 10,
  //   borderRadius: 8,
  //   borderWidth: 1,
  //   borderColor: '#E4E4E7',
  //   backgroundColor: '#F9F9F9',
  // },
  // copyButtonSuccess: {
  //   borderColor: '#BBF7D0',
  //   backgroundColor: '#F0FDF4',
  // },
  // copyButtonText: {
  //   fontSize: 14,
  //   color: '#52525B',
  // },
  // copyButtonTextSuccess: {
  //   color: '#16A34A',
  // },
});
