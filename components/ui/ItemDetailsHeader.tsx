import { Ionicons } from '@expo/vector-icons';
import { GeistText } from '@/components/GeistText';
import {
  Modal,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
  StyleSheet,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';

type Action = {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  destructive?: boolean;
};

type Props = {
  title: string;
  actions?: Action[];
};

export default function ItemDetailsHeader({ title, actions }: Props) {
  const router = useRouter();
  const [menuVisible, setMenuVisible] = useState(false);

  return (
    <View style={styles.header}>
      <TouchableOpacity onPress={() => router.back()} style={styles.iconButton}>
        <Ionicons name="chevron-back" size={24} color="#000" />
      </TouchableOpacity>
      <GeistText style={styles.headerTitle} weight={600}>
        {title}
      </GeistText>
      {actions && actions.length > 0 ? (
        <TouchableOpacity
          style={styles.iconButton}
          onPress={() => setMenuVisible(true)}
        >
          <Ionicons name="ellipsis-vertical" size={20} color="#000" />
        </TouchableOpacity>
      ) : (
        <View style={styles.iconButton} />
      )}

      {actions && actions.length > 0 && (
        <Modal
          visible={menuVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setMenuVisible(false)}
        >
          <TouchableWithoutFeedback onPress={() => setMenuVisible(false)}>
            <View style={styles.overlay}>
              <TouchableWithoutFeedback>
                <View style={styles.menu}>
                  {actions.map((action, index) => (
                    <TouchableOpacity
                      key={action.label}
                      style={[
                        styles.menuItem,
                        index < actions.length - 1 && styles.menuItemBorder,
                      ]}
                      onPress={() => {
                        setMenuVisible(false);
                        requestAnimationFrame(() => {
                          action.onPress();
                        });
                      }}
                      activeOpacity={0.7}
                    >
                      <Ionicons
                        name={action.icon}
                        size={20}
                        color={action.destructive ? '#EF4444' : '#18181B'}
                      />
                      <GeistText
                        weight={500}
                        style={[
                          styles.menuItemText,
                          action.destructive && styles.destructiveText,
                        ]}
                      >
                        {action.label}
                      </GeistText>
                    </TouchableOpacity>
                  ))}
                </View>
              </TouchableWithoutFeedback>
            </View>
          </TouchableWithoutFeedback>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E4E4E7',
  },
  iconButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 17,
    color: '#000000',
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0)',
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
  },
  menu: {
    marginTop: 50,
    marginRight: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    minWidth: 200,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  menuItemBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#E4E4E7',
  },
  menuItemText: {
    fontSize: 15,
    color: '#18181B',
  },
  destructiveText: {
    color: '#EF4444',
  },
});
