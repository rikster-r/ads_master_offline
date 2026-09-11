import { useCallback, useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import PagerView from 'react-native-pager-view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePreventRemove } from 'expo-router/react-navigation';
import { useLocalSearchParams, useNavigation } from 'expo-router';

import { EditOrgEmployees } from '@/components/organizations/editOrganizationTabs/EditEmployees';
import { EditOrgHouses } from '@/components/organizations/editOrganizationTabs/EditHouses';
import EditOrgInfo from '@/components/organizations/editOrganizationTabs/EditInfo';
import { EditTabs } from '@/components/ui/EditTabs';
import ItemDetailsHeader from '@/components/ui/ItemDetailsHeader';

const tabs = [
  { key: 'info', label: 'Инфо' },
  { key: 'employees', label: 'Сотрудники' },
  { key: 'houses', label: 'Дома' },
];

const OrganizationEditScreen = () => {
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
      <ItemDetailsHeader title="Редактировать организацию" />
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
          <EditOrgInfo
            hasUnsavedChanges={hasUnsavedChanges}
            setHasUnsavedChanges={setHasUnsavedChanges}
          />
        </View>
        <View key="employees" style={{ flex: 1 }}>
          <EditOrgEmployees />
        </View>
        <View key="houses" style={{ flex: 1 }}>
          <EditOrgHouses />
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
  formContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
});

export default OrganizationEditScreen;
