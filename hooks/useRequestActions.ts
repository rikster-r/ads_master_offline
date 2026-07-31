import * as ImagePicker from 'expo-image-picker';
import { Alert } from 'react-native';
import type { KeyedMutator } from 'swr';
import { useSWRConfig } from 'swr';
import { statusConfig } from '../constants/requests';

type Props = {
  request: Request | undefined;
  requestId: number;
  token: string;
  mutate: KeyedMutator<Request>;
};

export function useRequestActions({
  request,
  requestId,
  token,
  mutate,
}: Props) {
  const { mutate: globalMutate } = useSWRConfig();

  const revalidateRequestLists = () => {
    globalMutate(
      (key) =>
        Array.isArray(key) &&
        typeof key[0] === 'string' &&
        (key[0].includes('/requests?page=') || key[0].includes('/requests')),
      undefined,
      { revalidate: true },
    );
  };
  const handleStatusChange = async () => {
    if (!request) return;
    const currentStatus = statusConfig[request.status];
    if (!currentStatus?.nextStatus) return;

    try {
      const response = await fetch(
        `${process.env.EXPO_PUBLIC_API_URL}/requests/${requestId}/status`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ status: currentStatus.sentAPIStatus }),
        },
      );

      if (response.ok) {
        mutate({ ...request, status: currentStatus.nextStatus }, false);
        revalidateRequestLists();
      } else {
        const errorData = await response.json();
        Alert.alert(
          'Ошибка',
          errorData.message || 'Не удалось изменить статус',
        );
      }
    } catch (error) {
      Alert.alert('Ошибка', 'Не удалось подключиться к серверу');
    }
  };

  const handleAddFile = async (source: string) => {
    if (source === 'camera') {
      const permissionResult =
        await ImagePicker.requestCameraPermissionsAsync();

      if (!permissionResult.granted) {
        Alert.alert(
          'Требуется разрешение',
          'Необходимо разрешение на использование камеры',
        );
        return;
      }

      try {
        const result = await ImagePicker.launchCameraAsync({
          quality: 0.8,
        });

        if (!result.canceled && result.assets) {
          await uploadFiles(result.assets);
        }
      } catch (error) {
        Alert.alert('Ошибка', 'Не удалось сделать фото');
      }
    } else if (source === 'gallery') {
      const permissionResult =
        await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permissionResult.granted) {
        Alert.alert(
          'Требуется разрешение',
          'Необходимо разрешение на доступ к галерее',
        );
        return;
      }

      try {
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images', 'videos'],
          allowsMultipleSelection: true,
          quality: 0.8,
        });

        if (!result.canceled && result.assets) {
          await uploadFiles(result.assets);
        }
      } catch (error) {
        Alert.alert('Ошибка', 'Не удалось выбрать файлы');
      }
    }
  };

  const uploadFiles = async (assets: ImagePicker.ImagePickerAsset[]) => {
    try {
      const formData = new FormData();

      assets.forEach((asset) => {
        formData.append('files[]', {
          uri: asset.uri,
          type: asset.mimeType || 'image/jpeg',
          name: asset.fileName || `photo-${Date.now()}.jpg`,
        } as any);
      });

      const response = await fetch(
        `${process.env.EXPO_PUBLIC_API_URL}/requests/${requestId}/media`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'multipart/form-data',
          },
          body: formData,
        },
      );

      if (response.ok) {
        mutate();
        revalidateRequestLists();
        Alert.alert('Успешно', 'Фото добавлены');
      } else {
        const errorData = await response.json();
        Alert.alert(
          'Ошибка',
          errorData.message || 'Не удалось загрузить файлы',
        );
      }
    } catch (error) {
      Alert.alert('Ошибка', 'Не удалось загрузить файлы');
    }
  };

  const handleWorkDoneChange = async (newWorkDone: string) => {
    if (!request) return;

    // Оптимистическое обновление
    mutate({ ...request, work_done: newWorkDone.trim() }, false);

    try {
      const response = await fetch(
        `${process.env.EXPO_PUBLIC_API_URL}/requests/${requestId}/comment`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ comment: newWorkDone.trim() }),
        },
      );

      if (!response.ok) {
        throw new Error('Failed to save work done');
      }

      mutate();
      revalidateRequestLists();
    } catch (err) {
      console.error(err);
      // откатить оптимистическое обновление в случае ошибки
      mutate(request, false);
    }
  };

  const handleDeleteFiles = async (fileIds: number[]) => {
    if (!request) return;

    mutate(
      { ...request, files: request.files.filter((f) => !fileIds.includes(f.id)) },
      false,
    );

    try {
      const results = await Promise.all(
        fileIds.map((id) =>
          fetch(`${process.env.EXPO_PUBLIC_API_URL}/files/${id}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          }),
        ),
      );

      const allOk = results.every((r) => r.ok || r.status === 204);
      if (allOk) {
        mutate();
        revalidateRequestLists();
      } else {
        mutate(request, false);
        Alert.alert('Ошибка', 'Не удалось удалить файлы');
      }
    } catch {
      mutate(request, false);
      Alert.alert('Ошибка', 'Не удалось подключиться к серверу');
    }
  };

  return { handleStatusChange, handleAddFile, handleWorkDoneChange, handleDeleteFiles };
}
