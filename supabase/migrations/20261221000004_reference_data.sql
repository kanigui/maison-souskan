-- Maison Souskan — Version 1 : données de référence et stockage des photos
-- Les frais de livraison sont des valeurs de départ, modifiables dans Paramètres > Zones de livraison.

insert into locations (id, name, kind) values ('loc-depot', 'Dépôt principal', 'depot') on conflict do nothing;

insert into delivery_zones (id, name, area, fee) values
  ('zone-cocody', 'Cocody', 'abidjan', 1500),
  ('zone-plateau', 'Plateau', 'abidjan', 1500),
  ('zone-marcory', 'Marcory', 'abidjan', 1500),
  ('zone-treichville', 'Treichville', 'abidjan', 1500),
  ('zone-adjame', 'Adjamé', 'abidjan', 1500),
  ('zone-koumassi', 'Koumassi', 'abidjan', 2000),
  ('zone-yopougon', 'Yopougon', 'abidjan', 2000),
  ('zone-abobo', 'Abobo', 'abidjan', 2000),
  ('zone-port-bouet', 'Port-Bouët', 'abidjan', 2000),
  ('zone-attecoube', 'Attécoubé', 'abidjan', 2000),
  ('zone-bingerville', 'Bingerville', 'abidjan', 2500),
  ('zone-anyama', 'Anyama', 'abidjan', 2500),
  ('zone-songon', 'Songon', 'abidjan', 3000),
  ('zone-grand-bassam', 'Grand-Bassam', 'interieur', 3000),
  ('zone-yamoussoukro', 'Yamoussoukro', 'interieur', 4000),
  ('zone-bouake', 'Bouaké', 'interieur', 5000),
  ('zone-san-pedro', 'San-Pédro', 'interieur', 5000),
  ('zone-daloa', 'Daloa', 'interieur', 5000),
  ('zone-korhogo', 'Korhogo', 'interieur', 6000)
on conflict do nothing;

-- Photos des articles (publiques, pour le catalogue) et preuves de livraison (privées).
-- Le schéma storage n'existe que sur Supabase : ce bloc est ignoré ailleurs (tests locaux).
do $$
begin
  if to_regclass('storage.buckets') is null then return; end if;

  insert into storage.buckets (id, name, public) values ('articles', 'articles', true) on conflict (id) do nothing;
  insert into storage.buckets (id, name, public) values ('preuves', 'preuves', false) on conflict (id) do nothing;

  execute $p$create policy "photos articles : envoi par le stock et le gérant" on storage.objects for insert to authenticated
    with check (bucket_id = 'articles' and public.has_role('gerant', 'stock'))$p$;
  execute $p$create policy "photos articles : remplacement par le stock et le gérant" on storage.objects for update to authenticated
    using (bucket_id = 'articles' and public.has_role('gerant', 'stock'))$p$;
  execute $p$create policy "preuves : envoi par les livreurs et le bureau" on storage.objects for insert to authenticated
    with check (bucket_id = 'preuves' and public.has_role('gerant', 'stock', 'livreur'))$p$;
  execute $p$create policy "preuves : lecture par le bureau et leur auteur" on storage.objects for select to authenticated
    using (bucket_id = 'preuves' and (public.has_role('gerant', 'associe', 'stock') or owner = auth.uid()))$p$;
end $$;
