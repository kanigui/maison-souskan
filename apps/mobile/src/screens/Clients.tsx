import { useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { newId } from '@maison-souskan/core';
import { useShop } from '../shop';
import { Button, C, Field, Select, Sheet, s } from '../ui';

/** Choix d'un client, avec création rapide depuis une conversation WhatsApp ou Facebook */
export function ClientSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { state } = useShop();
  const [creating, setCreating] = useState(false);
  return (
    <View>
      <Select
        label="Client"
        value={value}
        onChange={onChange}
        options={[...state.clients].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ value: c.id, label: c.name, sub: [c.whatsapp, c.commune].filter(Boolean).join(' · ') }))}
      />
      <Pressable onPress={() => setCreating(true)} style={{ marginTop: -6, marginBottom: 12 }}>
        <Text style={{ color: C.accent, fontWeight: '600' }}>+ Nouveau client</Text>
      </Pressable>
      {creating && <NewClientSheet onClose={() => setCreating(false)} onCreated={onChange} />}
    </View>
  );
}

export function NewClientSheet({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { run } = useShop();
  const [name, setName] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [facebook, setFacebook] = useState('');
  const [commune, setCommune] = useState('');
  const [address, setAddress] = useState('');
  const [consent, setConsent] = useState(false);
  const save = async () => {
    const id = newId();
    if (await run({ type: 'upsert_client', client: { id, name, whatsapp, facebook, commune, address, preferences: '', marketing_consent: consent } }, 'Client ajouté')) {
      onCreated(id);
      onClose();
    }
  };
  return (
    <Sheet visible title="Nouveau client" onClose={onClose}>
      <Field label="Nom" value={name} onChangeText={setName} autoFocus />
      <Field label="Numéro WhatsApp" value={whatsapp} onChangeText={setWhatsapp} keyboardType="phone-pad" placeholder="07 07 00 00 00" />
      <Field label="Profil Facebook" value={facebook} onChangeText={setFacebook} autoCapitalize="none" />
      <Field label="Commune ou quartier" value={commune} onChangeText={setCommune} />
      <Field label="Adresse de livraison" value={address} onChangeText={setAddress} />
      <View style={[s.between, { marginBottom: 14 }]}>
        <Text style={[s.text, { flex: 1 }]}>Accepte de recevoir nos nouveautés et promotions</Text>
        <Switch value={consent} onValueChange={setConsent} trackColor={{ true: C.accent }} />
      </View>
      <Button kind="primary" title="Enregistrer" onPress={save} disabled={!name.trim()} />
    </Sheet>
  );
}
