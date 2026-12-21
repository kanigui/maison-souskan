import 'react-native-url-polyfill/auto';
import * as Crypto from 'expo-crypto';
import { registerRootComponent } from 'expo';

// Identifiants uniques générés sur le téléphone (commandes rejouables hors connexion)
const g = globalThis as { crypto?: { randomUUID?: () => string } };
if (!g.crypto) g.crypto = {};
if (!g.crypto.randomUUID) g.crypto.randomUUID = () => Crypto.randomUUID();

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { App } = require('./src/App');
registerRootComponent(App);
