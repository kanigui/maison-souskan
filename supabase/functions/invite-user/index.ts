// Fonction Supabase (Edge Function) : le gérant invite un collaborateur par e-mail.
// La création d'un compte demande la clé « service_role », qui ne doit jamais être dans l'application :
// elle reste ici, côté serveur. Déploiement : supabase functions deploy invite-user
import { createClient } from 'npm:@supabase/supabase-js@2';

const ROLES = ['gerant', 'associe', 'acheteuse', 'stock', 'vendeur', 'livreur'];

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

  // 1. Vérifier que l'appelant est un gérant actif
  const caller = createClient(url, anon, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data: role, error: roleError } = await caller.rpc('app_role');
  if (roleError || role !== 'gerant') return json({ error: 'Seul le gérant peut inviter un collaborateur.' }, 403);

  const { email, full_name, phone, role: newRole, redirect_to } = await req.json();
  if (typeof email !== 'string' || !email.includes('@')) return json({ error: 'Adresse e-mail invalide.' }, 400);
  if (!ROLES.includes(newRole)) return json({ error: 'Rôle invalide.' }, 400);

  // 2. Créer le compte et envoyer l'invitation
  const admin = createClient(url, service);
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { data: { full_name, phone }, redirectTo: redirect_to });
  if (error) return json({ error: error.message }, 400);

  // 3. Activer le profil avec le rôle choisi (le déclencheur l'a créé inactif)
  const { error: upError } = await admin.from('profiles').update({ full_name, phone, role: newRole, active: true }).eq('id', data.user.id);
  if (upError) return json({ error: upError.message }, 400);
  await admin.from('audit_log').insert({ actor_id: (await caller.auth.getUser()).data.user?.id, action: 'invitation', entity: 'utilisateur', entity_id: data.user.id, details: { email, role: newRole } });

  return json({ id: data.user.id });
});
