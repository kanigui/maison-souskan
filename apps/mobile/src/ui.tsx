import { useState, type ReactNode } from 'react';
import { FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';
import { formatFCFA } from '@maison-souskan/core';

export const C = {
  bg: '#f7f4f0',
  card: '#ffffff',
  bg3: '#f0ece5',
  border: '#ddd8cf',
  accent: '#9b6f2f',
  text: '#1e1b16',
  text2: '#6b5f4e',
  text3: '#a89880',
  green: '#2a7a52',
  red: '#b83030',
  blue: '#2c6fad',
  orange: '#b8620a',
};

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  pad: { padding: 14, paddingBottom: 40 },
  h1: { fontSize: 22, fontWeight: '700', color: C.text, marginBottom: 4 },
  h3: { fontSize: 12, fontWeight: '700', color: C.text2, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8, marginTop: 4 },
  muted: { color: C.text2, fontSize: 13 },
  text: { color: C.text, fontSize: 15 },
  bold: { fontWeight: '700', color: C.text, fontSize: 15 },
  card: { backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.border, padding: 14, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  input: { borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, backgroundColor: '#fff', color: C.text, minHeight: 46 },
  label: { fontSize: 13, color: C.text2, fontWeight: '600', marginBottom: 4 },
});

export function Money({ value, style }: { value: number | null | undefined; style?: object }) {
  return <Text style={[s.text, { fontVariant: ['tabular-nums'] }, style]}>{value == null ? '—' : formatFCFA(value)}</Text>;
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: ViewStyle; onPress?: () => void }) {
  if (onPress) {
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [s.card, style, pressed && { opacity: 0.7 }]}>
        {children}
      </Pressable>
    );
  }
  return <View style={[s.card, style]}>{children}</View>;
}

export function Button({ title, onPress, kind = 'default', disabled, small }: { title: string; onPress: () => void; kind?: 'default' | 'primary' | 'danger'; disabled?: boolean; small?: boolean }) {
  const bg = kind === 'primary' ? C.accent : '#fff';
  const color = kind === 'primary' ? '#fff' : kind === 'danger' ? C.red : C.text;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        backgroundColor: bg,
        borderColor: kind === 'primary' ? C.accent : C.border,
        borderWidth: 1,
        borderRadius: 10,
        paddingVertical: small ? 7 : 12,
        paddingHorizontal: small ? 12 : 16,
        alignItems: 'center',
        opacity: disabled ? 0.5 : pressed ? 0.75 : 1,
        minHeight: small ? 36 : 48,
        justifyContent: 'center',
      })}
    >
      <Text style={{ color, fontWeight: '600', fontSize: small ? 14 : 16 }}>{title}</Text>
    </Pressable>
  );
}

export function Field({ label, ...props }: { label: string } & TextInputProps) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput placeholderTextColor={C.text3} style={s.input} {...props} />
    </View>
  );
}

export function Badge({ label, color = C.text2 }: { label: string; color?: string }) {
  return (
    <View style={{ backgroundColor: `${color}1A`, borderRadius: 99, paddingHorizontal: 9, paddingVertical: 2, alignSelf: 'flex-start' }}>
      <Text style={{ color, fontSize: 12, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

export function Empty({ text }: { text: string }) {
  return <Text style={[s.muted, { textAlign: 'center', padding: 30 }]}>{text}</Text>;
}

/** Liste de choix plein écran avec recherche (remplace les menus déroulants) */
export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  placeholder = 'Choisir',
}: {
  label: string;
  value: T | '';
  options: { value: T; label: string; sub?: string }[];
  onChange: (v: T) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const current = options.find((o) => o.value === value);
  const list = options.filter((o) => !q || `${o.label} ${o.sub ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={s.label}>{label}</Text>
      <Pressable style={[s.input, { justifyContent: 'center' }]} onPress={() => setOpen(true)}>
        <Text style={{ color: current ? C.text : C.text3, fontSize: 16 }}>{current?.label ?? placeholder}</Text>
      </Pressable>
      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={[s.screen, { paddingTop: 48 }]}>
          <View style={[s.between, { paddingHorizontal: 14, marginBottom: 8 }]}>
            <Text style={s.h1}>{label}</Text>
            <Button small title="Fermer" onPress={() => setOpen(false)} />
          </View>
          {options.length > 8 && (
            <TextInput placeholder="Rechercher" placeholderTextColor={C.text3} value={q} onChangeText={setQ} style={[s.input, { marginHorizontal: 14, marginBottom: 8 }]} />
          )}
          <FlatList
            data={list}
            keyExtractor={(o) => o.value}
            contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 40 }}
            renderItem={({ item }) => (
              <Pressable
                onPress={() => {
                  onChange(item.value);
                  setOpen(false);
                  setQ('');
                }}
                style={({ pressed }) => [s.card, { marginBottom: 8, padding: 12 }, item.value === value && { borderColor: C.accent }, pressed && { opacity: 0.7 }]}
              >
                <Text style={s.bold}>{item.label}</Text>
                {item.sub && <Text style={s.muted}>{item.sub}</Text>}
              </Pressable>
            )}
            ListEmptyComponent={<Empty text="Aucun choix." />}
          />
        </View>
      </Modal>
    </View>
  );
}

export function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} transparent>
      <View style={{ flex: 1, backgroundColor: 'rgba(30,27,22,0.45)', justifyContent: 'flex-end' }}>
        <View style={{ backgroundColor: C.bg, borderTopLeftRadius: 18, borderTopRightRadius: 18, maxHeight: '92%' }}>
          <View style={[s.between, { padding: 14, borderBottomWidth: 1, borderColor: C.border }]}>
            <Text style={[s.h1, { fontSize: 18, marginBottom: 0 }]}>{title}</Text>
            <Button small title="Fermer" onPress={onClose} />
          </View>
          <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export const onlyDigits = (t: string) => t.replace(/\D/g, '');
