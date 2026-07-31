import React, { useEffect, useMemo } from 'react';
import { Linking, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { GeistText } from '@/components/GeistText';
import { useUser } from '@/context/currentUser';
import { formatCallDuration } from '@/lib/calls';
import { CallDirection } from '@/hooks/useCalls';

const NBSP = String.fromCharCode(160);

interface CallCardProps {
  call: Call;
  direction: CallDirection;
  isPlaying: boolean;
  onTogglePlay: (callId: number) => void;
  onPlaybackEnd: (callId: number) => void;
}

export const CallCard: React.FC<CallCardProps> = ({
  call,
  direction,
  isPlaying,
  onTogglePlay,
  onPlaybackEnd,
}) => {
  const { token } = useUser();

  const source = useMemo(
    () => ({
      uri: call.record,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    }),
    [call.record, token],
  );

  const player = useAudioPlayer(source, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);

  useEffect(() => {
    if (status.didJustFinish) {
      player.seekTo(0);
      onPlaybackEnd(call.id);
    }
  }, [status.didJustFinish, player, call.id, onPlaybackEnd]);

useEffect(() => {
  const run = async () => {
    try {
      if (isPlaying) {
        await player.play();
      } else {
        await player.pause();
      }
    } catch (e) {
      console.error("Player error:", e);
    }
  };

  run();
}, [isPlaying, player]);

  const progress =
    isPlaying && call.duration > 0
      ? Math.min(status.currentTime / call.duration, 1)
      : 0;

  const isOutgoing = direction === 'outgoing';
  const dispatcherLabel = call.user_name;
  const customerLabel = call.customer_name || 'Клиент';
  const callerLabel = isOutgoing ? dispatcherLabel : customerLabel;
  const calleeLabel = isOutgoing ? customerLabel : dispatcherLabel;
  const flowColor = isOutgoing ? '#2563EB' : '#059669';
  const phoneNoWrap = call.phone.split(' ').join(NBSP);

  return (
    <View style={styles.card}>
      <TouchableOpacity
        style={styles.playButton}
        onPress={() => onTogglePlay(call.id)}
        activeOpacity={0.7}
      >
        <Ionicons
          name={isPlaying ? 'pause' : 'play'}
          size={20}
          color="#FFFFFF"
          style={!isPlaying ? styles.playIconOffset : undefined}
        />
      </TouchableOpacity>

      <View style={styles.info}>
        <GeistText weight={600} style={styles.flowText} numberOfLines={2}>
          {callerLabel}
          <GeistText weight={600} style={{ color: flowColor }}>
            {' → '}
          </GeistText>
          {calleeLabel}
        </GeistText>

        <TouchableOpacity
          style={styles.phoneRow}
          onPress={() => Linking.openURL(`tel:${call.phone}`)}
          activeOpacity={0.5}
        >
          <Ionicons name="call-outline" size={16} color="#52525B" />
          <GeistText weight={400} style={styles.phoneText}>
            {phoneNoWrap}
          </GeistText>
          <Ionicons name="chevron-forward-outline" size={16} color="#A1A1AA" />
        </TouchableOpacity>

        <View style={styles.bottomRow}>
          <GeistText weight={400} style={styles.metaText} numberOfLines={1}>
            {call.created_at}
          </GeistText>
          <GeistText weight={400} style={styles.duration}>
            {formatCallDuration(call.duration)}
          </GeistText>
        </View>

        {isPlaying && (
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
          </View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    padding: 18,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E4E4E7',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
    marginBottom: 12,
    gap: 14,
  },
  playButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#1F5EDB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playIconOffset: {
    marginLeft: 2,
  },
  info: {
    flex: 1,
    justifyContent: 'center',
  },
  flowText: {
    fontSize: 16,
    color: '#18181B',
    lineHeight: 22,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
  },
  phoneText: {
    fontSize: 14,
    color: '#3F3F46',
    flex: 1,
  },
  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    gap: 8,
  },
  metaText: {
    fontSize: 13,
    color: '#A1A1AA',
    flex: 1,
  },
  duration: {
    fontSize: 13,
    color: '#71717A',
  },
  progressTrack: {
    height: 3,
    borderRadius: 2,
    backgroundColor: '#F1F1F1',
    marginTop: 10,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#1F5EDB',
    borderRadius: 2,
  },
});
