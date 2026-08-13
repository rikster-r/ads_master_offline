import { Redirect, Tabs } from 'expo-router';
import { useUser } from '@/context/currentUser';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Pressable, StyleSheet, View } from 'react-native';
import { SyncStatusIndicator } from '@/components/SyncStatusIndicator';

const TabBarButton = ({ children, onPress }: any) => (
  <Pressable
    onPress={onPress}
    style={({ pressed }) => [
      {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        opacity: pressed ? 0.5 : 1,
        transform: [{ scale: pressed ? 0.95 : 1 }],
      },
    ]}
  >
    {children}
  </Pressable>
);

export default function AdminTabsLayout() {
  const { user, isLoading } = useUser();
  const insets = useSafeAreaInsets();

  if (isLoading) {
    return null;
  }
  if (!user) {
    return <Redirect href="/(auth)/login" />;
  }

  const tabBarHeight = 70 + insets.bottom;

  return (
    <View style={styles.root}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: '#007AFF',
          tabBarInactiveTintColor: '#8E8E93',
          tabBarStyle: {
            borderTopWidth: 0,
            elevation: 5,
            shadowColor: '#000',
            shadowOffset: { width: 0, height: -2 },
            shadowOpacity: 0.1,
            shadowRadius: 8,
            height: tabBarHeight,
            paddingBottom: insets.bottom + 6,
            paddingTop: 8,
          },
          tabBarLabelStyle: {
            fontSize: 12,
            fontWeight: '600',
            marginTop: 4,
          },
          tabBarButton: (props) => <TabBarButton {...props} />,
        }}
      >
        <Tabs.Screen
          name="organizations"
          options={{
            title: 'Организации',
            tabBarIcon: ({ color, size, focused }) => (
              <Ionicons
                name={focused ? 'briefcase' : 'briefcase-outline'}
                size={size}
                color={color}
              />
            ),
          }}
        />
        <Tabs.Screen
          name="houses"
          options={{
            title: 'Дома',
            tabBarIcon: ({ color, size, focused }) => (
              <Ionicons
                name={focused ? 'business' : 'business-outline'}
                size={size}
                color={color}
              />
            ),
          }}
        />
      </Tabs>
      <View
        pointerEvents="box-none"
        style={[styles.fabContainer, { bottom: tabBarHeight + 16 }]}
      >
        <SyncStatusIndicator />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  fabContainer: {
    position: 'absolute',
    right: 16,
  },
});
