import { useMemo, useState } from 'react';
import { FlatList, Image, RefreshControl, Text, TextInput, View } from 'react-native';
import { articleShareText, articleStock, availableQty, can, newId, variantPrice, whatsappShareLink, type Article } from '@maison-souskan/core';
import { useShop } from '../shop';
import { Badge, Button, C, Card, Empty, Field, Money, Select, Sheet, onlyDigits, s } from '../ui';
import { open } from '../labels';
import { ClientSelect } from './Clients';

export function ArticlesScreen() {
  const { state, refresh, user } = useShop();
  const [q, setQ] = useState('');
  const [onlyAvailable, setOnlyAvailable] = useState(true);
  const [detail, setDetail] = useState<Article | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const list = useMemo(
    () =>
      state.articles
        .map((a) => ({ a, st: articleStock(state, a.id) }))
        .filter(({ a }) => !q || `${a.name} ${a.code} ${a.category}`.toLowerCase().includes(q.toLowerCase()))
        .filter(({ st }) => !onlyAvailable || st.available > 0)
        .sort((x, y) => x.a.name.localeCompare(y.a.name)),
    [state, q, onlyAvailable],
  );

  return (
    <View style={{ flex: 1 }}>
      <View style={{ padding: 14, paddingBottom: 6 }}>
        <Text style={s.h1}>Articles</Text>
        <TextInput placeholder="Rechercher un article" placeholderTextColor={C.text3} value={q} onChangeText={setQ} style={s.input} />
        <View style={[s.row, { marginTop: 8 }]}>
          <Button small kind={onlyAvailable ? 'primary' : 'default'} title="Disponibles" onPress={() => setOnlyAvailable(true)} />
          <Button small kind={!onlyAvailable ? 'primary' : 'default'} title="Tous" onPress={() => setOnlyAvailable(false)} />
        </View>
      </View>
      <FlatList
        data={list}
        keyExtractor={(x) => x.a.id}
        contentContainerStyle={{ padding: 14, paddingTop: 6 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await refresh(); setRefreshing(false); }} />}
        ListEmptyComponent={<Empty text="Aucun article." />}
        renderItem={({ item: { a, st } }) => (
          <Card onPress={() => setDetail(a)} style={{ flexDirection: 'row', gap: 12 }}>
            {a.photos[0] ? (
              <Image source={{ uri: a.photos[0] }} style={{ width: 64, height: 64, borderRadius: 8 }} />
            ) : (
              <View style={{ width: 64, height: 64, borderRadius: 8, backgroundColor: C.bg3, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 26 }}>👗</Text></View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={s.bold}>{a.name}</Text>
              <Text style={s.muted}>{a.code} · {a.category}</Text>
              <View style={[s.between, { marginTop: 4 }]}>
                <Money value={a.sale_price} />
                {st.available > 0 ? <Badge label={`${st.available} dispo.`} color={st.below_threshold ? C.orange : C.green} /> : <Badge label="Épuisé" color={C.red} />}
              </View>
            </View>
          </Card>
        )}
      />
      {detail && <ArticleSheet article={detail} onClose={() => setDetail(null)} canReserve={can(user!.role, 'reserver')} />}
    </View>
  );
}

function ArticleSheet({ article, onClose, canReserve }: { article: Article; onClose: () => void; canReserve: boolean }) {
  const { state, run } = useShop();
  const variants = state.variants.filter((v) => v.article_id === article.id);
  const [variantId, setVariantId] = useState(variants.find((v) => availableQty(state, v.id) > 0)?.id ?? '');
  const [clientId, setClientId] = useState('');
  const [qty, setQty] = useState('1');
  const location = state.locations.find((l) => variantId && availableQty(state, variantId, l.id) > 0);

  const reserve = async () => {
    if (!location) return;
    if (await run({ type: 'reserve', id: newId(), variant_id: variantId, location_id: location.id, client_id: clientId, qty: Number(qty) || 1 }, 'Article réservé')) onClose();
  };

  return (
    <Sheet visible title={article.name} onClose={onClose}>
      {article.photos.length > 0 && <Image source={{ uri: article.photos[0] }} style={{ width: '100%', aspectRatio: 1, borderRadius: 12, marginBottom: 12 }} />}
      <Money value={article.sale_price} style={{ fontSize: 22, fontWeight: '700', marginBottom: 8 }} />
      {article.description ? <Text style={[s.text, { marginBottom: 8 }]}>{article.description}</Text> : null}
      <Text style={s.h3}>Tailles</Text>
      {variants.map((v) => (
        <View key={v.id} style={[s.between, { paddingVertical: 6, borderBottomWidth: 1, borderColor: C.border }]}>
          <Text style={s.text}>{v.label || 'Unique'}</Text>
          <Money value={variantPrice(state, v)} />
          <Text style={s.muted}>{availableQty(state, v.id)} dispo.</Text>
        </View>
      ))}
      <View style={{ marginTop: 12, marginBottom: 12 }}>
        <Button title="Partager sur WhatsApp" onPress={() => open(whatsappShareLink(articleShareText(state, article.id)))} />
      </View>
      {canReserve && variants.some((v) => availableQty(state, v.id) > 0) && (
        <>
          <Text style={s.h3}>Réserver pour un client</Text>
          <Select label="Taille" value={variantId} onChange={setVariantId} options={variants.filter((v) => availableQty(state, v.id) > 0).map((v) => ({ value: v.id, label: v.label || 'Unique', sub: `${availableQty(state, v.id)} disponible(s)` }))} />
          <ClientSelect value={clientId} onChange={setClientId} />
          <Field label="Quantité" value={qty} onChangeText={(t) => setQty(onlyDigits(t))} keyboardType="number-pad" />
          <Button kind="primary" title="Réserver" onPress={reserve} disabled={!variantId || !clientId} />
        </>
      )}
    </Sheet>
  );
}
