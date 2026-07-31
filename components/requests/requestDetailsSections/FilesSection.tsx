import React, { useMemo, useState } from 'react';
import {
  View,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Alert,
  Modal,
  Pressable,
  StatusBar,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GeistText } from '@/components/GeistText';
import { useUser } from '@/context/currentUser';

const isImage = (file: File) => file.format?.startsWith('image/');
const isVideo = (file: File) => file.format?.startsWith('video/');

const VideoThumbnail = ({
  file,
  token,
  style,
}: {
  file: File;
  token: string | null;
  style: any;
}) => {
  const player = useVideoPlayer(
    {
      uri: file.url,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    },
    (p) => {
      p.muted = true;
    },
  );

  return (
    <View style={style}>
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        nativeControls={false}
        pointerEvents="none"
      />
      <View style={styles.playOverlay}>
        <Ionicons
          name="play"
          size={16}
          color="#FFFFFF"
          style={styles.playIconOffset}
        />
      </View>
    </View>
  );
};

const VideoModal = ({ file, onClose }: { file: File; onClose: () => void }) => {
  const { token } = useUser();
  const insets = useSafeAreaInsets();

  const player = useVideoPlayer(
    {
      uri: file.url,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    },
    (p) => {
      p.play();
    },
  );

  return (
    <View style={styles.videoModalContainer}>
      <Pressable
        style={[styles.closeButton, { top: insets.top + 12 }]}
        onPress={onClose}
      >
        <Ionicons name="close" size={24} color="#FFFFFF" />
      </Pressable>

      <VideoView
        player={player}
        style={styles.fullVideo}
        contentFit="contain"
        nativeControls
      />
    </View>
  );
};

interface FilesSectionProps {
  files: File[];
  onAddFile: (source: 'camera' | 'gallery') => void;
  onImagePress: (images: File[], index: number) => void;
  onDeleteFiles?: (fileIds: number[]) => void;
}

const FilesSection: React.FC<FilesSectionProps> = ({
  files,
  onAddFile,
  onImagePress,
  onDeleteFiles,
}) => {
  const { token } = useUser();
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [selectedVideo, setSelectedVideo] = useState<File | null>(null);

  const imageFiles = useMemo(() => files.filter(isImage), [files]);

  const handleAddFilePress = () => {
    Alert.alert(
      'Добавить файл',
      'Выберите способ добавления',
      [
        {
          text: 'Сделать фото',
          onPress: () => onAddFile('camera'),
        },
        {
          text: 'Выбрать из галереи',
          onPress: () => onAddFile('gallery'),
        },
      ],
      { cancelable: true },
    );
  };

  const handleLongPress = (fileId: number) => {
    if (!onDeleteFiles) return;
    setSelectionMode(true);
    setSelectedIds([fileId]);
  };

  const handleThumbnailPress = (file: File) => {
    if (selectionMode) {
      setSelectedIds((prev) => {
        const result = prev.includes(file.id)
          ? prev.filter((id) => id !== file.id)
          : [...prev, file.id];

        if (result.length === 0) setSelectionMode(false);
        return result;
      });
      return;
    }

    if (isImage(file)) {
      const index = imageFiles.findIndex((f) => f.id === file.id);
      onImagePress(imageFiles, index >= 0 ? index : 0);
    } else if (isVideo(file)) {
      setSelectedVideo(file);
    }
  };

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedIds([]);
  };

  const handleDelete = () => {
    Alert.alert(
      'Удалить файлы',
      `Удалить ${selectedIds.length} ${selectedIds.length === 1 ? 'файл' : 'файла'}?`,
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: () => {
            onDeleteFiles!(selectedIds);
            exitSelectionMode();
          },
        },
      ],
    );
  };

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <GeistText weight={600} style={styles.sectionTitle}>
          Файлы ({files.length})
        </GeistText>
        {selectionMode ? (
          <View style={styles.selectionActions}>
            <TouchableOpacity
              onPress={exitSelectionMode}
              style={styles.cancelButton}
            >
              <GeistText weight={500} style={styles.cancelText}>
                Отмена
              </GeistText>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleDelete}
              disabled={selectedIds.length === 0}
              style={[
                styles.deleteButton,
                selectedIds.length === 0 && styles.deleteButtonDisabled,
              ]}
            >
              <Ionicons
                name="trash-outline"
                size={15}
                color={selectedIds.length > 0 ? '#EF4444' : '#A1A1AA'}
              />
              <GeistText
                weight={500}
                style={[
                  styles.deleteButtonText,
                  selectedIds.length === 0 && styles.deleteButtonTextDisabled,
                ]}
              >
                Удалить ({selectedIds.length})
              </GeistText>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            onPress={handleAddFilePress}
            style={styles.addButton}
          >
            <Ionicons name="add" size={20} color="#1F5EDB" />
            <GeistText weight={500} style={styles.addButtonText}>
              Добавить
            </GeistText>
          </TouchableOpacity>
        )}
      </View>
      {files.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.imageScroll}
        >
          {files.map((file, index) => {
            const isSelected = selectedIds.includes(file.id);
            return (
              <TouchableOpacity
                activeOpacity={0.85}
                key={file.id || index}
                onPress={() => handleThumbnailPress(file)}
                onLongPress={() => handleLongPress(file.id)}
                delayLongPress={350}
                style={[
                  styles.imageContainer,
                  isSelected && styles.imageContainerSelected,
                ]}
              >
                {isVideo(file) ? (
                  <VideoThumbnail
                    file={file}
                    token={token}
                    style={[
                      styles.thumbnailImage,
                      selectionMode && !isSelected && styles.thumbnailDimmed,
                    ]}
                  />
                ) : (
                  <Image
                    source={{
                      uri: file.url,
                      headers: token
                        ? { Authorization: `Bearer ${token}` }
                        : undefined,
                    }}
                    style={[
                      styles.thumbnailImage,
                      selectionMode && !isSelected && styles.thumbnailDimmed,
                    ]}
                    contentFit="cover"
                  />
                )}
                {selectionMode && (
                  <View style={styles.checkboxContainer}>
                    <View
                      style={[
                        styles.checkbox,
                        isSelected && styles.checkboxSelected,
                      ]}
                    >
                      {isSelected && (
                        <Ionicons name="checkmark" size={12} color="#FFFFFF" />
                      )}
                    </View>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      ) : (
        <View style={styles.emptyCard}>
          <Ionicons name="image-outline" size={32} color="#A1A1AA" />
          <GeistText weight={400} style={styles.emptyText}>
            Файлы не добавлены
          </GeistText>
        </View>
      )}

      <Modal
        visible={!!selectedVideo}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedVideo(null)}
        statusBarTranslucent
      >
        <StatusBar backgroundColor="rgba(0,0,0,0.95)" barStyle="light-content" />
        {selectedVideo && (
          <VideoModal
            file={selectedVideo}
            onClose={() => setSelectedVideo(null)}
          />
        )}
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  section: {
    paddingHorizontal: 24,
    marginTop: 24,
  },
  sectionTitle: {
    fontSize: 18,
    color: '#09090B',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: '#F0F5FF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#D0E0FF',
  },
  addButtonText: {
    fontSize: 14,
    color: '#1F5EDB',
  },
  selectionActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cancelButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  cancelText: {
    fontSize: 14,
    color: '#52525B',
  },
  deleteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: '#FEF2F2',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  deleteButtonDisabled: {
    backgroundColor: '#F4F4F5',
    borderColor: '#E4E4E7',
  },
  deleteButtonText: {
    fontSize: 14,
    color: '#EF4444',
  },
  deleteButtonTextDisabled: {
    color: '#A1A1AA',
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E4E4E7',
    padding: 24,
    alignItems: 'center',
    gap: 8,
  },
  emptyText: {
    fontSize: 14,
    color: '#A1A1AA',
  },
  imageScroll: {
    marginBottom: 16,
  },
  imageContainer: {
    position: 'relative',
    marginRight: 12,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  imageContainerSelected: {
    borderColor: '#1F5EDB',
  },
  thumbnailImage: {
    width: 120,
    height: 120,
    borderRadius: 10,
  },
  thumbnailDimmed: {
    opacity: 0.5,
  },
  playOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.2)',
  },
  playIconOffset: {
    marginLeft: 2,
  },
  checkboxContainer: {
    position: 'absolute',
    top: 6,
    right: 6,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkboxSelected: {
    backgroundColor: '#1F5EDB',
    borderColor: '#1F5EDB',
  },
  videoModalContainer: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.95)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  closeButton: {
    position: 'absolute',
    right: 16,
    zIndex: 10,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  fullVideo: {
    width: '100%',
    height: '100%',
  },
});

export default FilesSection;
