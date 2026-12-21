import { newId } from '@maison-souskan/core';
import { supabase } from './shop';

/** Réduit une photo (téléphone d'entrée de gamme, connexion faible) avant envoi. */
async function shrink(file: File, maxSide = 1200, quality = 0.8): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b!), 'image/jpeg', quality));
}

/**
 * Envoie une photo et renvoie son adresse.
 * Production : stockage Supabase (bucket « articles » public, « preuves » privé).
 * Démonstration : image réduite enregistrée dans le navigateur.
 */
export async function uploadPhoto(file: File, bucket: 'articles' | 'preuves'): Promise<string> {
  const blob = await shrink(file, bucket === 'articles' ? 1200 : 900);
  if (!supabase) {
    return new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.readAsDataURL(blob);
    });
  }
  const path = `${new Date().getFullYear()}/${newId()}.jpg`;
  const { error } = await supabase.storage.from(bucket).upload(path, blob, { contentType: 'image/jpeg' });
  if (error) throw new Error(`Envoi de la photo impossible : ${error.message}`);
  if (bucket === 'articles') return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
  return `${bucket}/${path}`;
}
