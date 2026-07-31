import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';

const getDeviceName = () => Device.deviceName ?? Device.modelName ?? 'Unknown';

const getDevicePushToken = async (): Promise<string | null> => {
  if (!Device.isDevice) return null;

  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;
  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }
  if (finalStatus !== 'granted') return null;

  const { data } = await Notifications.getDevicePushTokenAsync();
  return data;
};

export const registerPushToken = async (authToken: string, userId: number) => {
  const pushToken = await getDevicePushToken();
  if (!pushToken) return;

  try {
    await fetch(`${process.env.EXPO_PUBLIC_API_URL}/notifications/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        user_id: userId,
        push_token: pushToken,
        device_name: getDeviceName(),
      }),
    });
  } catch (error) {
    console.error('Failed to register push token', error);
  }
};

export const unregisterPushToken = async (authToken: string) => {
  const pushToken = await getDevicePushToken();
  if (!pushToken) return;

  try {
    await fetch(`${process.env.EXPO_PUBLIC_API_URL}/notifications/token`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ push_token: pushToken }),
    });
  } catch (error) {
    console.error('Failed to unregister push token', error);
  }
};
