import React, { useEffect, useState } from 'react';
import {
  StyleSheet,
  TouchableOpacity,
  View,
  Pressable,
  Modal,
} from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { GeistText } from '@/components/GeistText';
import { Ionicons } from '@expo/vector-icons';

interface StatusModalProps {
  visible: boolean;
  title: string;
  message: string;
  confirmText: string;
  cancelText?: string;
  onConfirm: () => void;
  onCancel?: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  iconColor?: string;
  confirmColor?: string;
}

const StatusModal: React.FC<StatusModalProps> = ({
  visible,
  title,
  message,
  confirmText,
  cancelText,
  onConfirm,
  onCancel,
  icon = 'checkmark-circle',
  iconColor = '#0A7E5E',
  confirmColor = '#0A7E5E',
}) => {
  const scale = useSharedValue(0.5);
  const opacity = useSharedValue(0);
  const [internalVisible, setInternalVisible] = useState(visible);

  useEffect(() => {
    if (visible) {
      setInternalVisible(true);

      // Animate in with iOS-like spring
      scale.value = withSpring(1, {
        stiffness: 300,
        damping: 25,
        mass: 0.8,
        overshootClamping: false,
      });
      opacity.value = withTiming(1, { duration: 250 });
    } else {
      // Animate out smoothly
      scale.value = withTiming(0.95, { duration: 150 });
      opacity.value = withTiming(0, { duration: 150 });

      const timeout = setTimeout(() => {
        setInternalVisible(false);
      }, 150);

      return () => clearTimeout(timeout);
    }
  }, [visible, opacity, scale]);

  const animatedStyle = useAnimatedStyle(() => {
    return {
      transform: [{ scale: scale.value }],
      opacity: opacity.value,
    };
  });

  const backdropStyle = useAnimatedStyle(() => {
    return {
      opacity: opacity.value * 0.5,
    };
  });

  return (
    <Modal transparent visible={internalVisible} onRequestClose={onCancel}>
      {/* Backdrop */}
      <Pressable style={styles.backdrop} onPress={onCancel}>
        <Animated.View style={[styles.backdropOverlay, backdropStyle]} />
      </Pressable>

      {/* Modal Content */}
      <View style={styles.centeredView} pointerEvents="box-none">
        <Animated.View style={[styles.modalContainer, animatedStyle]}>
          {/* Icon */}
          <View
            style={[
              styles.iconContainer,
              { backgroundColor: `${iconColor}15` },
            ]}
          >
            <Ionicons name={icon} size={32} color={iconColor} />
          </View>

          {/* Title */}
          <GeistText weight={600} style={styles.title}>
            {title}
          </GeistText>

          {/* Message */}
          <GeistText weight={400} style={styles.message}>
            {message}
          </GeistText>

          {/* Buttons */}
          <View style={styles.buttons}>
            {cancelText && onCancel && (
              <TouchableOpacity
                style={[styles.button, styles.cancelButton]}
                onPress={onCancel}
                activeOpacity={0.7}
              >
                <GeistText weight={500} style={styles.cancelText}>
                  {cancelText}
                </GeistText>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[
                styles.button,
                styles.confirmButton,
                { backgroundColor: confirmColor },
                !cancelText && styles.fullWidth,
              ]}
              onPress={onConfirm}
              activeOpacity={0.8}
            >
              <GeistText weight={600} style={styles.confirmText}>
                {confirmText}
              </GeistText>
            </TouchableOpacity>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1,
  },
  backdropOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#000',
  },
  centeredView: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 2,
  },
  modalContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    width: '85%',
    maxWidth: 400,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 12,
  },
  iconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 20,
    color: '#18181B',
    textAlign: 'center',
    marginBottom: 12,
  },
  message: {
    fontSize: 15,
    color: '#52525B',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 24,
  },
  buttons: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  button: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  fullWidth: {
    flex: 1,
  },
  cancelButton: {
    backgroundColor: '#F4F4F5',
  },
  cancelText: {
    fontSize: 16,
    color: '#52525B',
  },
  confirmButton: {
    backgroundColor: '#0A7E5E',
  },
  confirmText: {
    fontSize: 16,
    color: '#FFFFFF',
  },
});

export default StatusModal;
