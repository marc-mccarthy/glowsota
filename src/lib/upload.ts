import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { supabase } from './supabase';

type Asset = { uri: string; width: number; height: number };

async function resized(uri: string, longEdge: number, srcW: number, srcH: number) {
  const ctx = ImageManipulator.manipulate(uri);
  if (Math.max(srcW, srcH) > longEdge) ctx.resize(srcW >= srcH ? { width: longEdge } : { height: longEdge });
  const ref = await ctx.renderAsync();
  // Re-encoding drops the camera's metadata, including its GPS position.
  return ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
}

const fileName = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function put(bucket: string, path: string, uri: string) {
  const body = await (await fetch(uri)).arrayBuffer();
  const { error } = await supabase.storage.from(bucket).upload(path, body, { contentType: 'image/jpeg', cacheControl: '3600' });
  if (error) throw error;
}

/** Resizes one picked photo on the device, uploads both sizes, and registers it on the display. */
export async function uploadPhoto(displayId: string, asset: Asset) {
  // The public link names the display and a keyed folder, never the uploader's id.
  const { data: folder, error: folderError } = await supabase.rpc('photo_folder', { p_display: displayId });
  if (folderError) throw folderError;
  const base = `${displayId}/${folder}/${fileName()}`;
  const full = await resized(asset.uri, 2048, asset.width, asset.height);
  const thumb = await resized(asset.uri, 480, asset.width, asset.height);
  await put('photos', `${base}.jpg`, full.uri);
  try {
    await put('photos', `${base}_t.jpg`, thumb.uri);
  } catch (error) {
    await removeFiles([`${base}.jpg`]);
    throw error;
  }
  const { error } = await supabase.rpc('add_photo', {
    p_display: displayId, p_path_full: `${base}.jpg`, p_path_thumb: `${base}_t.jpg`, p_width: full.width, p_height: full.height,
  });
  // Only a refusal has a code; a lost reply may hide a saved photo, whose files must stay.
  if (error?.code) await removeFiles([`${base}.jpg`, `${base}_t.jpg`]);
  if (error) throw error;
}

async function removeFiles(paths: string[]) {
  const { error } = await supabase.storage.from('photos').remove(paths);
  if (error) console.warn('Could not remove unregistered photo files', error.message);
}

/** Uploads a claim photo to the private claims bucket, which only moderators and the claimant read, and returns its path. */
export async function uploadClaimPhoto(displayId: string, userId: string, asset: Asset) {
  const path = `${userId}/${displayId}/${fileName()}.jpg`;
  const img = await resized(asset.uri, 1600, asset.width, asset.height);
  await put('claims', path, img.uri);
  return path;
}
