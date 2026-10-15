import React from 'react';
import { Alert, StyleSheet, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { GeistText } from '@/components/GeistText';
import { UserPopover } from './UserPopover';
import { useUser } from '@/context/currentUser';
import { getSyncStatus } from '@/sync/syncStatus';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  showUserButton?: boolean;
  // Rendered to the left of the profile button — e.g. houses.tsx's
  // active-only filter switch. Sync status lives in a global FAB
  // (app/(tabs)/_layout.tsx) instead of here, since PageHeader is shared
  // by every tab screen.
  rightAccessory?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  showUserButton = true,
  rightAccessory,
}) => {
  const { user, logout } = useUser();
  const [showUserPopover, setShowUserPopover] = React.useState(false);
  const insets = useSafeAreaInsets();

  const handleLogout = () => {
    setShowUserPopover(false);

    // Logout wipes all local data, including edits not yet sent to the
    // server — make sure that's a deliberate choice.
    const { pendingCount, failedCount } = getSyncStatus();
    const unsent = pendingCount + failedCount;
    if (unsent === 0) {
      logout();
      return;
    }
    Alert.alert(
      'Есть неотправленные изменения',
      `Изменений, ещё не отправленных на сервер: ${unsent}. Если выйти сейчас, они будут потеряны.`,
      [
        { text: 'Отмена', style: 'cancel' },
        { text: 'Выйти', style: 'destructive', onPress: () => logout() },
      ],
    );
  };

  return (
    <>
      <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
        <View style={styles.headerContent}>
          <View>
            <GeistText weight={700} style={styles.mainTitle}>
              {title}
            </GeistText>
            {subtitle && (
              <GeistText weight={400} style={styles.subtitle}>
                {subtitle}
              </GeistText>
            )}
          </View>

          <View style={styles.headerActions}>
            {rightAccessory}
            {showUserButton && (
              <TouchableOpacity
                style={styles.userButton}
                onPress={() => {
                  setShowUserPopover(true);
                }}
              >
                <Ionicons
                  name="person-circle-outline"
                  size={32}
                  color="#52525B"
                />
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
      <UserPopover
        visible={showUserPopover}
        user={user}
        onClose={() => setShowUserPopover(false)}
        onLogout={handleLogout}
      />
    </>
  );
};

const styles = StyleSheet.create({
  header: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 24,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#EAECF0',
  },
  headerContent: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  mainTitle: {
    fontSize: 24,
    color: '#09090B',
    lineHeight: 36,
  },
  subtitle: {
    fontSize: 15,
    color: '#52525B',
    marginTop: 4,
  },
  userButton: {
    padding: 4,
    borderRadius: 20,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
