import React, { useState } from 'react';
import { GeistText } from '@/components/GeistText';
import { LegendList } from '@legendapp/list/react-native';
import { StyleSheet } from 'react-native';
import { CallCard } from './CallCard';
import { CallDirection } from '@/hooks/useCalls';

interface CallCardsListProps {
  calls: Call[];
  direction: CallDirection;
  emptyMessage?: string;
  onEndReached?: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  ListFooterComponent?: React.ReactElement | null;
  isLoadingMore?: boolean;
}

export const CallCardsList: React.FC<CallCardsListProps> = ({
  calls,
  direction,
  emptyMessage = 'Звонки не найдены.',
  onEndReached,
  onRefresh,
  refreshing = false,
  ListFooterComponent,
  isLoadingMore,
}) => {
  const [playingId, setPlayingId] = useState<number | null>(null);

  const handleTogglePlay = (callId: number) => {
    setPlayingId((current) => (current === callId ? null : callId));
  };

  const handlePlaybackEnd = (callId: number) => {
    setPlayingId((current) => (current === callId ? null : current));
  };

  return (
    <LegendList
      data={calls}
      keyExtractor={(item) => item.id.toString()}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.list}
      estimatedItemSize={110}
      recycleItems
      extraData={playingId}
      onEndReached={onEndReached}
      onEndReachedThreshold={0.5}
      refreshing={refreshing}
      onRefresh={onRefresh}
      renderItem={({ item }) => (
        <CallCard
          call={item}
          direction={direction}
          isPlaying={playingId === item.id}
          onTogglePlay={handleTogglePlay}
          onPlaybackEnd={handlePlaybackEnd}
        />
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
