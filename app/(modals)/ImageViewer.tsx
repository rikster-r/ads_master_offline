import React, { useEffect, useRef, useState } from 'react';
import { View, TouchableOpacity, Alert, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GeistText } from '@/components/GeistText';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUser } from '@/context/currentUser';
import { useSWRConfig } from 'swr';
import ImageViewing from 'react-native-image-viewing';

export default function ImageViewer() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { token } = useUser();
  const { mutate: globalMutate } = useSWRConfig();
  const { files: filesParam, selectedIndex: selectedIndexParam, requestId } =
    useLocalSearchParams<{ files: string; selectedIndex: string; requestId: string }>();

  const initialFiles: File[] = JSON.parse(filesParam || '[]');
  const initialIndex = Number(selectedIndexParam || 0);

  const [localFiles, setLocalFiles] = useState<File[]>(initialFiles);
  // viewerIndex is only updated after deletion to reposition the viewer.
  // Swipe tracking uses a ref to avoid re-rendering (which causes flash).
  const [viewerIndex, setViewerIndex] = useState(initialIndex);
  const currentIndexRef = useRef(initialIndex);

  // The underlying viewer renders images with React Native's core <Image>,
  // which fails to decode these private, header-authenticated files (the
  // server returns them as generic binary downloads). Fetching the bytes
  // ourselves and handing the viewer a data URI sidesteps that entirely.
  const [dataUris, setDataUris] = useState<Record<number, string>>({});

  useEffect(() => {
    let cancelled = false;

    localFiles.forEach((file) => {
      if (dataUris[file.id]) return;

      (async () => {
        try {
          const response = await fetch(file.url, {
            headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          });
          const blob = await response.blob();
          const reader = new FileReader();
          reader.onloadend = () => {
            if (cancelled || typeof reader.result !== 'string') return;
            const base64 = reader.result.split(',')[1];
            setDataUris((prev) => ({
              ...prev,
              [file.id]: `data:${file.format};base64,${base64}`,
            }));
          };
          reader.readAsDataURL(blob);
        } catch (e) {
          console.error('Failed to load image', e);
        }
      })();
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localFiles, token]);

  const images = localFiles.map((file) => ({
    uri: dataUris[file.id] || file.url,
  }));

  const revalidateRequest = () => {
    if (!requestId) return;
    globalMutate(
      (key) =>
        Array.isArray(key) &&
        typeof key[0] === 'string' &&
        key[0].includes(`/requests/${requestId}`),
      undefined,
      { revalidate: true },
    );
  };

  const handleDelete = (index: number) => {
    const file = localFiles[index];
    if (!file?.id) return;

    Alert.alert(
      'Удалить фото',
      'Вы уверены, что хотите удалить это фото?',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: async () => {
            try {
              const response = await fetch(
                `${process.env.EXPO_PUBLIC_API_URL}/files/${file.id}`,
                {
                  method: 'DELETE',
                  headers: { Authorization: `Bearer ${token}` },
                },
              );

              if (response.ok || response.status === 204) {
                const newFiles = localFiles.filter((_, i) => i !== index);
                revalidateRequest();

                if (newFiles.length === 0) {
                  router.back();
                } else {
                  const newIndex = Math.min(index, newFiles.length - 1);
                  currentIndexRef.current = newIndex;
                  setViewerIndex(newIndex);
                  setLocalFiles(newFiles);
                }
              } else {
                Alert.alert('Ошибка', 'Не удалось удалить фото');
              }
            } catch {
              Alert.alert('Ошибка', 'Не удалось подключиться к серверу');
            }
          },
        },
      ],
    );
  };

  if (!localFiles.length) return null;

  return (
    <ImageViewing
      images={images}
      imageIndex={viewerIndex}
      visible
      onRequestClose={() => router.back()}
      onImageIndexChange={(idx) => { currentIndexRef.current = idx; }}
      swipeToCloseEnabled={false}
      doubleTapToZoomEnabled
      HeaderComponent={({ imageIndex }) => (
        <View style={[styles.header, { paddingTop: insets.top - 16 }]}>
          <View style={styles.counterContainer}>
            <GeistText weight={500} style={styles.counter}>
              {imageIndex + 1} из {localFiles.length}
            </GeistText>
          </View>
          <View style={styles.headerActions}>
            {requestId && (
              <TouchableOpacity
                onPress={() => handleDelete(imageIndex)}
                style={styles.iconButton}
              >
                <Ionicons name="trash-outline" size={20} color="#FFFFFF" />
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={() => router.back()} style={styles.iconButton}>
              <Ionicons name="close" size={24} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconButton: {
    padding: 8,
    borderRadius: 100,
    backgroundColor: '#000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  counterContainer: {
    backgroundColor: '#000',
    padding: 8,
    paddingHorizontal: 16,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  counter: { fontSize: 16, color: '#FFFFFF' },
});
