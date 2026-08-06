// app/sync-issues.tsx
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, StyleSheet, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GeistText } from '@/components/GeistText';
import ItemDetailsHeader from '@/components/ui/ItemDetailsHeader';
import { getDb } from '@/db/client';
import { getFailedOperations, discardFailedOperation, type FailedOperation } from '@/sync/failedOperations';

const ENTITY_LABELS: Record<string, string> = {
  house: 'Дом',
  organization: 'Организация',
  employee: 'Сотрудник',
};

const SyncIssuesScreen = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<FailedOperation[] | null>(null);
  const [processingId, setProcessingId] = useState<number | null>(null);

  const load = useCallback(async () => {
    const db = await getDb();
    setItems(await getFailedOperations(db));
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const handleDiscard = async (item: FailedOperation) => {
    setProcessingId(item.id);
    try {
      const db = await getDb();
      await discardFailedOperation(db, item.id);
      await load();
    } catch (error) {
      console.error('Error discarding failed operation:', error);
      Alert.alert('Ошибка', 'Не удалось отклонить операцию. Проверьте подключение к интернету.');
    } finally {
      setProcessingId(null);
    }
  };

  const handleOpenAndFix = async (item: FailedOperation) => {
    setProcessingId(item.id);
    try {
      const db = await getDb();
      await discardFailedOperation(db, item.id);
      if (item.type === 'house') {
        router.push({ pathname: '/houses/[id]/edit', params: { id: item.localId } });
      } else if (item.type === 'organization') {
        router.push({ pathname: '/organizations/[id]/edit', params: { id: item.localId } });
      } else if (item.parentOrganizationLocalId) {
        router.push({
          pathname: '/organizations/[id]/edit',
          params: { id: item.parentOrganizationLocalId, tab: 'employees' },
        });
      }
    } catch (error) {
      console.error('Error opening item for fix:', error);
      Alert.alert('Ошибка', 'Не удалось открыть запись для исправления. Проверьте подключение к интернету.');
    } finally {
      setProcessingId(null);
    }
  };

  const canOpenAndFix = (item: FailedOperation) => item.allReferencedResolved && item.method === 'PUT';

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ItemDetailsHeader title="Ошибки синхронизации" />
      {items === null ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#18181B" />
        </View>
      ) : items.length === 0 ? (
        <View style={styles.emptyContainer}>
          <GeistText weight={600} style={styles.emptyText}>
            Нет ошибок синхронизации
          </GeistText>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => {
            const isProcessing = processingId === item.id;
            return (
              <View style={styles.card}>
                <GeistText weight={600} style={styles.cardTitle}>
                  {ENTITY_LABELS[item.type] ?? item.type}: {item.label}
                </GeistText>
                {item.lastError && (
                  <GeistText weight={400} style={styles.cardError}>
                    {item.lastError}
                  </GeistText>
                )}
                <View style={styles.actions}>
                  <TouchableOpacity
                    style={[styles.discardButton, isProcessing && styles.buttonDisabled]}
                    onPress={() => handleDiscard(item)}
                    disabled={isProcessing}
                  >
                    {isProcessing ? (
                      <ActivityIndicator size="small" color="#52525B" />
                    ) : (
                      <GeistText weight={600} style={styles.discardButtonText}>
                        Отклонить
                      </GeistText>
                    )}
                  </TouchableOpacity>
                  {canOpenAndFix(item) && (
                    <TouchableOpacity
                      style={[styles.fixButton, isProcessing && styles.buttonDisabled]}
                      onPress={() => handleOpenAndFix(item)}
                      disabled={isProcessing}
                    >
                      {isProcessing ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <GeistText weight={600} style={styles.fixButtonText}>
                          Открыть и исправить
                        </GeistText>
                      )}
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            );
          }}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FAFAFA',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  emptyText: {
    fontSize: 16,
    color: '#71717A',
  },
  listContent: {
    padding: 16,
    gap: 12,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E4E4E7',
    padding: 16,
    marginBottom: 12,
  },
  cardTitle: {
    fontSize: 15,
    color: '#18181B',
  },
  cardError: {
    fontSize: 13,
    color: '#B91C1C',
    marginTop: 6,
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 12,
  },
  discardButton: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E4E4E7',
    alignItems: 'center',
  },
  discardButtonText: {
    fontSize: 14,
    color: '#52525B',
  },
  fixButton: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#18181B',
    alignItems: 'center',
  },
  fixButtonText: {
    fontSize: 14,
    color: '#FFFFFF',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
});

export default SyncIssuesScreen;
