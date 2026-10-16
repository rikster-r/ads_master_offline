import { GeistText } from '@/components/GeistText';
import { useUser } from '@/context/currentUser';
import { useHouseDetails } from '@/hooks/useHouseDetails';
import { isAdmin } from '@/lib/roles';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import React, { useState, useMemo, useRef } from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ImageViewing from 'react-native-image-viewing';
import { ensureFileCached } from '@/sync/fileCache';
import { createLiveFileCacheDeps } from '@/sync/liveFileCacheDeps';
import { resolveOpenableUri } from '@/lib/openFile';

const VideoModal = ({
  file,
  uri,
  onClose,
  insets,
}: {
  file: HouseFile;
  uri: string;
  onClose: () => void;
  insets: { top: number; bottom: number };
}) => {
  const player = useVideoPlayer({ uri }, (p) => {
    p.play();
  });

  return (
    <View style={styles.mediaModalContainer}>
      <Pressable
        style={[styles.closeButton, { top: insets.top + 12 }]}
        onPress={onClose}
      >
        <Ionicons name="close" size={24} color="#fff" />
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

const ViewHouseFiles = () => {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useUser();
  const admin = !!user && isAdmin(user);
  const insets = useSafeAreaInsets();
  const { house, isLoading } = useHouseDetails(id);
  const [imageViewerOpen, setImageViewerOpen] = useState(false);
  const [imageViewerIndex, setImageViewerIndex] = useState(0);
  const [selectedVideo, setSelectedVideo] = useState<{
    file: HouseFile;
    uri: string;
  } | null>(null);
  const [resolvedImageUris, setResolvedImageUris] = useState<Record<
    number,
    string
  > | null>(null);
  const latestRequestedFileIdRef = useRef<number | null>(null);
  const [prevId, setPrevId] = useState(id);

  const imageFiles = useMemo(
    () => (house?.files ?? []).filter((f) => f.mime_type?.startsWith('image/')),
    [house?.files],
  );

  const imageViewerImages = useMemo(
    () => imageFiles.map((f) => ({ uri: resolvedImageUris?.[f.id] ?? f.file })),
    [imageFiles, resolvedImageUris],
  );

  // Reset resolved image URIs when navigating to a different house — done
  // during render (not in an effect) to avoid an extra render pass, see
  // react-hooks/set-state-in-effect.
  if (id !== prevId) {
    setPrevId(id);
    setResolvedImageUris(null);
  }

  const getFileIcon = (mime: string) => {
    if (mime?.startsWith('image/')) return 'image-outline';
    if (mime?.startsWith('video/')) return 'videocam-outline';
    if (mime === 'application/pdf') return 'document-text-outline';
    return 'document-outline';
  };

  const openImageGallery = async (file: HouseFile) => {
    const idx = imageFiles.findIndex((f) => f.id === file.id);
    setImageViewerIndex(idx >= 0 ? idx : 0);
    setImageViewerOpen(true);

    if (resolvedImageUris) return; // already resolved for this house's gallery

    const cacheDeps = await createLiveFileCacheDeps();
    const entries = await Promise.all(
      imageFiles.map(async (f) => {
        const localPath = (f as HouseFile & { local_path: string | null })
          .local_path;
        const uri = await ensureFileCached(f.id, f.file, localPath, cacheDeps);
        return [f.id, uri] as const;
      }),
    );
    setResolvedImageUris(Object.fromEntries(entries));
  };

  const handleFilePress = async (file: HouseFile) => {
    if (file.mime_type?.startsWith('image/')) {
      openImageGallery(file);
      return;
    }

    latestRequestedFileIdRef.current = file.id;
    let uri = file.file;
    try {
      const cacheDeps = await createLiveFileCacheDeps();
      uri = await ensureFileCached(file.id, file.file, file.local_path, cacheDeps);
    } catch (e) {
      console.error('Failed to resolve cached file, falling back to remote URL:', e);
    }
    if (latestRequestedFileIdRef.current !== file.id) return; // a newer tap superseded this one

    if (file.mime_type?.startsWith('video/')) {
      setSelectedVideo({ file, uri });
      return;
    }

    try {
      await Linking.openURL(await resolveOpenableUri(uri));
    } catch (e) {
      console.error('Failed to open file', e);
    }
  };

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#18181B" />
      </View>
    );
  }

  if (!house) return null;

  return (
    <>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + (admin ? 110 : 32) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {house.files && house.files.length > 0 ? (
          <View style={styles.card}>
            <GeistText weight={600} style={styles.sectionTitle}>
              Файлы
            </GeistText>
            {house.files.map((file, index) => (
              <Pressable
                key={index}
                onPress={() => handleFilePress(file as HouseFile)}
                style={({ pressed }) => [
                  styles.fileRow,
                  index > 0 && styles.fileRowWithBorder,
                  pressed && styles.fileRowPressed,
                ]}
              >
                <Ionicons
                  name={getFileIcon(file.mime_type)}
                  size={20}
                  color="#52525B"
                />
                <GeistText
                  weight={400}
                  style={styles.fileName}
                  numberOfLines={1}
                >
                  {file.name}
                </GeistText>
                <GeistText
                  weight={400}
                  style={styles.fileFormat}
                  numberOfLines={1}
                >
                  {file.format?.toUpperCase()}
                </GeistText>
                <Ionicons name="chevron-forward" size={16} color="#A1A1AA" />
              </Pressable>
            ))}
          </View>
        ) : (
          <View style={styles.emptyContainer}>
            <Ionicons name="document-outline" size={64} color="#D4D4D8" />
            <GeistText weight={600} style={styles.emptyText}>
              Файлы отсутствуют
            </GeistText>
          </View>
        )}
      </ScrollView>

      <ImageViewing
        images={imageViewerImages}
        imageIndex={imageViewerIndex}
        visible={imageViewerOpen}
        onRequestClose={() => setImageViewerOpen(false)}
        onImageIndexChange={setImageViewerIndex}
        swipeToCloseEnabled={false}
        doubleTapToZoomEnabled
        HeaderComponent={({ imageIndex }) => (
          <View style={[styles.imageViewerHeader, { paddingTop: insets.top - 16 }]}>
            <View style={styles.imageCounterContainer}>
              <GeistText weight={500} style={styles.imageCounter}>
                {imageIndex + 1} из {imageFiles.length}
              </GeistText>
            </View>
            <TouchableOpacity
              onPress={() => setImageViewerOpen(false)}
              style={styles.iconButton}
            >
              <Ionicons name="close" size={24} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        )}
      />

      {/* Video modal */}
      <Modal
        visible={!!selectedVideo}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedVideo(null)}
        statusBarTranslucent
      >
        <StatusBar
          backgroundColor="rgba(0,0,0,0.95)"
          barStyle="light-content"
        />
        {selectedVideo && (
          <VideoModal
            file={selectedVideo.file}
            uri={selectedVideo.uri}
            onClose={() => setSelectedVideo(null)}
            insets={insets}
          />
        )}
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  scrollView: {
    flex: 1,
    backgroundColor: '#FAFAFA',
  },
  scrollContent: {
    padding: 16,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#FAFAFA',
  },
  card: {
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
  },
  sectionTitle: {
    fontSize: 17,
    color: '#18181B',
    marginBottom: 16,
  },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    gap: 10,
  },
  fileRowWithBorder: {
    borderTopWidth: 1,
    borderTopColor: '#F1F1F1',
    marginTop: 2,
  },
  fileRowPressed: {
    opacity: 0.6,
  },
  fileName: {
    flex: 1,
    fontSize: 14,
    color: '#18181B',
  },
  fileFormat: {
    fontSize: 13,
    color: '#71717A',
    maxWidth: 80,
    flexShrink: 1,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 80,
  },
  emptyText: {
    fontSize: 18,
    color: '#18181B',
    marginTop: 16,
  },
  imageViewerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  imageCounterContainer: {
    backgroundColor: '#000',
    padding: 8,
    paddingHorizontal: 16,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  imageCounter: { fontSize: 16, color: '#FFFFFF' },
  iconButton: {
    padding: 8,
    borderRadius: 100,
    backgroundColor: '#000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  mediaModalContainer: {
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

export default ViewHouseFiles;
