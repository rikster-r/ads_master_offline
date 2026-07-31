import { GeistText } from '@/components/GeistText';
import { LegendList } from '@legendapp/list/react-native';
import { StyleSheet } from 'react-native';
import { RequestCard } from './RequestCard';

interface RequestsListProps {
  requests: Request[];
  onRequestPress?: (requestId: string) => void;
  emptyMessage?: string;
  onEndReached?: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  ListFooterComponent?: React.ReactElement | null;
  isLoadingMore?: boolean;
  showStatus?: boolean;
}

export const RequestCardsList: React.FC<RequestsListProps> = ({
  requests,
  onRequestPress,
  emptyMessage = 'Нет заявок по заданным критериям.',
  onEndReached,
  onRefresh,
  refreshing = false,
  ListFooterComponent,
  isLoadingMore,
  showStatus = false,
}) => {
  return (
    <LegendList
      data={requests}
      keyExtractor={(item) => item.id.toString()}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.list}
      estimatedItemSize={200}
      recycleItems
      onEndReached={onEndReached}
      onEndReachedThreshold={0.5}
      refreshing={refreshing}
      onRefresh={onRefresh}
      renderItem={({ item }) => (
        <RequestCard request={item} onPress={onRequestPress} showStatus={showStatus} />
      )}
      ListFooterComponent={isLoadingMore ? ListFooterComponent : null}
      ListEmptyComponent={
        <GeistText weight={400} style={styles.emptyText}>
          {refreshing ? '' : emptyMessage}
        </GeistText>
      }
    />
  );
};

const styles = StyleSheet.create({
  list: {
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 32,
    flexGrow: 1,
  },
  emptyText: {
    fontSize: 15,
    color: '#71717A',
    textAlign: 'center',
    marginTop: 32,
    fontStyle: 'italic',
  },
});
