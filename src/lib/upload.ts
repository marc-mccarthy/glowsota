import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { supabase } from './supabase';

async function resized(uri: string, longEdge: number, srcW: number, srcH: number) {
  const ctx = ImageManipulator.manipulate(uri);
  if (Math.max(srcW, srcH) > longEdge) ctx.resize(srcW >= srcH ? { width: longEdge } : { height: longEdge });
  const ref = await ctx.renderAsync();
  // Re-encoding drops the camera's metadata, including its GPS position.
  return ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
}

/** Resizes one picked photo on the device, uploads both sizes, and registers it on the display. */
export async function uploadPhoto(displayId: string, userId: string, asset: { uri: string; width: number; height: number }) {
  const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const base = `${userId}/${displayId}/${name}`;
  const full = await resized(asset.uri, 2048, asset.width, asset.height);
  const thumb = await resized(asset.uri, 480, asset.width, asset.height);

  for (const [path, img] of [[`${base}.jpg`, full], [`${base}_t.jpg`, thumb]] as const) {
    const body = await (await fetch(img.uri)).arrayBuffer();
    const { error } = await supabase.storage.from('photos').upload(path, body, { contentType: 'image/jpeg', cacheControl: '31536000' });
    if (error) throw error;
  }
  const { error } = await supabase.rpc('add_photo', {
    p_display: displayId, p_path_full: `${base}.jpg`, p_path_thumb: `${base}_t.jpg`, p_width: full.width, p_height: full.height,
  });
  if (error) throw error;
}
