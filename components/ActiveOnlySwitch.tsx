import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';

// Custom track+thumb (a native RN Switch can't be sized/styled to match
// the rest of the header) — larger than PageHeader's 40x40 profile button,
// per explicit design direction to make it more prominent/tappable.
export const ActiveOnlySwitch = ({
  value,
  onValueChange,
}: {
  value: boolean;
  onValueChange: (value: boolean) => void;
}) => (
  <TouchableOpacity
    style={styles.activeOnlySwitch}
    onPress={() => onValueChange(!value)}
    activeOpacity={0.7}
  >
    <View style={[styles.switchTrack, value && styles.switchTrackOn]}>
      <View style={[styles.switchThumb, value && styles.switchThumbOn]} />
    </View>
  </TouchableOpacity>
);

const styles = StyleSheet.create({
  activeOnlySwitch: {
    width: 52,
    height: 52,
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
  },
  switchTrack: {
    width: 44,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#D4D4D8',
    padding: 2,
    justifyContent: 'center',
  },
  switchTrackOn: {
    backgroundColor: '#007AFF',
  },
  switchThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
  },
  switchThumbOn: {
    transform: [{ translateX: 20 }],
  },
});
