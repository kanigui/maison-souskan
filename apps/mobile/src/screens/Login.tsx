import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useShop } from '../shop';
import { Button, C, Card, Field, s } from '../ui';

export function LoginScreen() {
  const { remote } = useShop();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!remote) return;
    setBusy(true);
    setError('');
    try {
      await remote.signIn(email.trim(), password);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 60 }} keyboardShouldPersistTaps="handled">
          <Text style={[s.h1, { color: C.accent, fontSize: 28, textAlign: 'center', marginBottom: 24 }]}>Maison Souskan</Text>
          <Card>
            <Text style={[s.h1, { fontSize: 18 }]}>Connexion</Text>
            <Field label="Adresse e-mail" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
            <Field label="Mot de passe" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" onSubmitEditing={submit} />
            {error ? <Text style={{ color: C.red, marginBottom: 10 }}>{error}</Text> : null}
            <Button kind="primary" title={busy ? 'Connexion…' : 'Se connecter'} onPress={submit} disabled={busy || !email || !password} />
            <Text style={[s.muted, { marginTop: 12 }]}>Votre compte est créé par le gérant. Mot de passe oublié : utilisez l'application web ou demandez au gérant.</Text>
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function InactiveScreen() {
  const { remote } = useShop();
  return (
    <SafeAreaView style={[s.screen, { padding: 20, justifyContent: 'center' }]}>
      <Card>
        <Text style={s.h1}>Compte en attente</Text>
        <Text style={[s.text, { marginBottom: 12 }]}>Le gérant doit activer votre compte et vous attribuer un rôle.</Text>
        <View>{remote && <Button title="Se déconnecter" onPress={() => void remote.signOut()} />}</View>
      </Card>
    </SafeAreaView>
  );
}
