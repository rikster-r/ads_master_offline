import { useCallback, useRef, useState } from 'react';
import { View, StyleSheet, Alert } from 'react-native';
import PagerView from 'react-native-pager-view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePreventRemove } from 'expo-router/react-navigation';
import { useLocalSearchParams, useNavigation } from 'expo-router';

import EditHouseInfo from '@/components/houses/editHouseTabs/EditInfo';
import EditExtra from '@/components/houses/editHouseTabs/EditExtra';
import EditHouseOrganization from '@/components/houses/editHouseTabs/EditOrganization';
import EditFiles from '@/components/houses/editHouseTabs/EditFiles';
import { EditTabs } from '@/components/ui/EditTabs';
import ItemDetailsHeader from '@/components/ui/ItemDetailsHeader';

const tabs = [
  { key: 'info', label: 'Инфо' },
  { key: 'oo', label: 'ОО' },
  { key: 'other', label: 'Прочее' },
  { key: 'files', label: 'Файлы' },
];

const HouseEditScreen = () => {
  const insets = useSafeAreaInsets();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const [activeTab, setActiveTab] = useState(tab || 'info');
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const navigation = useNavigation();
  const pagerRef = useRef<PagerView>(null);

  const confirmTabChange = useCallback(
    (next: () => void) => {
      if (!hasUnsavedChanges) {
        next();
        return;
      }

      Alert.alert(
        'Несохранённые изменения',
        'На этой вкладке есть несохранённые изменения. Вы уверены, что хотите уйти?',
        [
          { text: 'Отмена', style: 'cancel' },
          {
            text: 'Уйти',
            style: 'destructive',
            onPress: () => {
              setHasUnsavedChanges(false);
              next();
            },
          },
        ],
      );
    },
    [hasUnsavedChanges],
  );

  const handleTabChange = useCallback(
    (newTab: string) => {
      confirmTabChange(() => {
        setActiveTab(newTab);
        const index = tabs.findIndex((t) => t.key === newTab);
        pagerRef.current?.setPage(index);
      });
    },
    [confirmTabChange],
  );

  const handlePageSelected = useCallback(
    (index: number) => {
      setActiveTab(tabs[index].key);
    },
    [],
  );

  usePreventRemove(hasUnsavedChanges, ({ data }) => {
    Alert.alert(
      'Несохранённые изменения',
      'У вас есть несохранённые изменения. Покинуть экран?',
      [
        { text: 'Отмена', style: 'cancel', onPress: () => {} },
        {
          text: 'Уйти',
          style: 'destructive',
          onPress: () => {
            setHasUnsavedChanges(false);
            navigation.dispatch(data.action);
          },
        },
      ],
    );
  });

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ItemDetailsHeader title="Редактировать дом" />
      <EditTabs
        tabs={tabs}
        activeTab={activeTab}
        onChange={handleTabChange}
      />

      <PagerView
        ref={pagerRef}
        style={styles.formContainer}
        initialPage={tabs.findIndex((t) => t.key === (tab || 'info'))}
        onPageSelected={(e) => handlePageSelected(e.nativeEvent.position)}
        scrollEnabled={!hasUnsavedChanges}
      >
        <View key="info" style={{ flex: 1 }}>
          <EditHouseInfo
            hasUnsavedChanges={hasUnsavedChanges}
            setHasUnsavedChanges={setHasUnsavedChanges}
          />
        </View>
        <View key="oo" style={{ flex: 1 }}>
          <EditHouseOrganization
            hasUnsavedChanges={hasUnsavedChanges}
            setHasUnsavedChanges={setHasUnsavedChanges}
          />
        </View>
        <View key="other" style={{ flex: 1 }}>
          <EditExtra
            hasUnsavedChanges={hasUnsavedChanges}
            setHasUnsavedChanges={setHasUnsavedChanges}
          />
        </View>
        <View key="files" style={{ flex: 1 }}>
          <EditFiles />
        </View>
      </PagerView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FAFAFA',
  },
  tabsContainer: {
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  formContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
});

export default HouseEditScreen;
