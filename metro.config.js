const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Some third-party libraries (e.g. @nandorojo/swr-react-native) still import
// directly from @react-navigation/native for hooks like useNavigation(). As
// of the SDK 57 migration off react-navigation, expo-router bundles its own
// internal fork instead, and the real @react-navigation/native package is no
// longer installed in this project. Expo's own Metro resolver only
// auto-redirects @react-navigation/core imports coming from node_modules
// (see withMetroMultiPlatform.js in @expo/cli) — extend the same redirect to
// /native so those hooks resolve against expo-router's actual mounted
// navigation tree instead of failing to resolve at all.
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === '@react-navigation/native') {
    return context.resolveRequest(context, 'expo-router/react-navigation', platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
