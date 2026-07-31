import React, { useEffect, useRef } from 'react';
import {
  ScrollView,
  TouchableOpacity,
  View,
  Dimensions,
  StyleSheet,
} from 'react-native';
import { GeistText } from '@/components/GeistText';

interface StatusTabsProps {
  tabs: string[];
  selected: string;
  onSelect: (tab: string) => void;
  tabItemsCount?: Record<string, number>; // tab name: count of new items
}

const { width: screenWidth } = Dimensions.get('window');

export const StatusTabs: React.FC<StatusTabsProps> = ({
  tabs,
  selected,
  onSelect,
  tabItemsCount,
}) => {
  const scrollViewRef = useRef<ScrollView>(null);

  const scrollToTab = (index: number) => {
    if (scrollViewRef.current) {
      const tabWidth = 60 + 14 * 2; // minWidth + padding
      const tabMargin = 12;
      const totalTabWidth = tabWidth + tabMargin;
      const tabCenter = 24 + index * totalTabWidth + tabWidth / 2;
      const scrollPosition = Math.max(0, tabCenter - screenWidth / 2);

      scrollViewRef.current.scrollTo({ x: scrollPosition, animated: true });
    }
  };

  const handlePress = (tab: string, index: number) => {
    onSelect(tab);
    scrollToTab(index);
  };

  useEffect(() => {
    const index = tabs.indexOf(selected);
    if (index !== -1) {
      scrollToTab(index);
    }
  }, [selected, tabs]);

  return (
    <View style={styles.container}>
      <ScrollView
        ref={scrollViewRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        <View style={{ flexDirection: 'row', gap: 12 }}>
          {tabs.map((tab, index) => {
            const isActive = selected === tab;
            const count = tabItemsCount?.[tab] ?? 0;
            const showBadge = count > 0;

            return (
              <TouchableOpacity
                key={tab}
                onPress={() => handlePress(tab, index)}
                style={[
                  styles.tab,
                  isActive ? styles.activeTab : styles.inactiveTab,
                ]}
              >
                <GeistText
                  weight={500}
                  style={[
                    styles.tabText,
                    isActive ? styles.activeTabText : styles.inactiveTabText,
                  ]}
                >
                  {tab}
                </GeistText>

                {showBadge && (
                  <View style={styles.badge}>
                    <GeistText weight={600} style={styles.badgeText}>
                      {count > 99 ? '99+' : count}
                    </GeistText>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#EAECF0',
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 12,
  },
  tab: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    minWidth: 60,
    alignItems: 'center',
    position: 'relative',
  },
  activeTab: {
    backgroundColor: '#F0F5FF',
    borderColor: '#D0E0FF',
  },
  inactiveTab: {
    backgroundColor: '#FAFAFA',
    borderColor: '#E4E4E7',
  },
  tabText: {
    fontSize: 14,
  },
  activeTabText: {
    color: '#1F5EDB',
  },
  inactiveTabText: {
    color: '#71717A',
  },
  badge: {
    position: 'absolute',
    top: -6,
    right: -6,
    backgroundColor: '#EF4444',
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    lineHeight: 14,
  },
});
