module.exports = {
  expo: {
    name: 'ADS Мастер Оффлайн',
    slug: 'ads-master-offline',
    version: '1.0.0',
    orientation: 'portrait',
    icon: './assets/icons/mainIconWithBackground.png',
    scheme: 'ads-master',
    userInterfaceStyle: 'dark',
    newArchEnabled: true,
    android: {
      edgeToEdgeEnabled: true,
      package: 'com.riksterr.adsmasteroffline',
      googleServicesFile:
        process.env.GOOGLE_SERVICES_JSON || './google-services.json',
      permissions: [
        'android.permission.ACCESS_FINE_LOCATION',
        'android.permission.ACCESS_COARSE_LOCATION',
      ],
    },
    ios: {
      supportsTablet: true,
      infoPlist: {
        NSLocationWhenInUseUsageDescription:
          'Для отслеживания вашего местоположения во время работы.',
      },
    },
    plugins: [
      'expo-router',
      'expo-location',
      [
        'expo-splash-screen',
        {
          image: './assets/icons/mainIcon.png',
          imageWidth: 200,
          resizeMode: 'contain',
          backgroundColor: '#fff',
        },
      ],
      'expo-secure-store',
      'expo-video',
      'expo-audio',
      [
        'react-native-edge-to-edge',
        {
          android: {
            parentTheme: 'Default',
            enforceNavigationBarContrast: false,
          },
        },
      ],
      [
        'expo-notifications',
        {
          icon: './assets/icons/mainIconWithBackground.png',
          defaultChannel: 'default',
        },
      ],
      [
        'expo-image-picker',
        {
          photosPermission:
            'Приложение использует галерею для загрузки фотографий',
          cameraPermission:
            'Приложение использует камеру для съемки фотографий',
        },
      ],
    ],
    experiments: {
      typedRoutes: true,
    },
    extra: {
      router: {},
      eas: {
        projectId: 'dd20f5d2-152c-48bf-9dd3-d64bc60b3cf7',
      },
    },
    owner: 'riksterr',
    build: {
      development: {
        developmentClient: true,
        distribution: 'internal',
      },
      preview: {
        distribution: 'internal',
        android: {
          buildType: 'apk',
        },
      },
      production: {
        distribution: 'internal',
        android: {
          buildType: 'apk',
        },
      },
    },
  },
};
