import { useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { type Href, Link, router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';

import { Button } from '@/components/Button';
import Map from '@/components/Map';
import { loginHref } from '@/lib/next';
import { hasEmail, supabase, useSession } from '@/lib/supabase';
import { c, s } from '@/lib/theme';
import { TAGS } from '@/lib/types';
import { uploadPhoto } from '@/lib/upload';

export default function AddScreen() {
  const session = useSession();
  const qc = useQueryClient();
  const [spot, setSpot] = useState<{ lng: number; lat: number } | null>(null);
  const [title, setTitle] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [zip, setZip] = useState('');
  const [source, setSource] = useState<'pin' | 'metrogis'>('pin');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState<string[]>(['drive_by', 'free']);
  const [isOwner, setIsOwner] = useState(false);
  const [photos, setPhotos] = useState<ImagePicker.ImagePickerAsset[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<string | null>(null);

  async function pick(lng: number, lat: number) {
    setSpot({ lng, lat });
    // Fill in the address when the address data is loaded and a point is close by.
    const { data } = await supabase.rpc('nearest_address', { p_lng: lng, p_lat: lat });
    const hit = (data as { full_address: string; city: string | null; zip: string | null; meters: number }[] | null)?.[0];
    if (hit && hit.meters <= 40) {
      setAddress(hit.full_address);
      if (hit.city) setCity(hit.city);
      if (hit.zip) setZip(hit.zip);
      setSource('metrogis');
    } else setSource('pin');
  }

  async function useMyLocation() {
    setError(null);
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return setError('Location permission was not given. Tap the map to place the pin instead.');
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    await pick(pos.coords.longitude, pos.coords.latitude);
  }

  async function choosePhotos() {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 6, quality: 1 });
    if (!res.canceled) setPhotos(res.assets.slice(0, 6));
  }

  async function submit() {
    if (!spot || !hasEmail(session)) return;
    setBusy(true);
    setError(null);
    setDuplicate(null);
    try {
      setProgress('Saving the display');
      const { data, error } = await supabase.rpc('create_display', {
        p_title: title, p_description: description, p_lng: spot.lng, p_lat: spot.lat,
        p_address: address, p_city: city, p_zip: zip || null, p_tags: tags, p_is_owner: isOwner, p_address_source: source,
      });
      if (error) {
        const m = /^duplicate:(.+)$/.exec(error.message);
        if (m) return setDuplicate(m[1]);
        throw error;
      }
      const row = (data as { id: string; slug: string }[])[0];
      let failed = 0;
      for (const [i, a] of photos.entries()) {
        setProgress(`Uploading photo ${i + 1} of ${photos.length}`);
        try {
          await uploadPhoto(row.id, session.user.id, a);
        } catch {
          failed += 1;
        }
      }
      await qc.invalidateQueries({ queryKey: ['pins'] });
      if (failed) alert(`${failed} photo(s) did not upload. You can add them from the display page.`);
      router.replace(`/d/${row.slug}`);
    } catch (e) {
      setError(String((e as { message?: string })?.message ?? e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  if (session === undefined) return <View style={s.screen} />;
  if (!hasEmail(session))
    return (
      <View style={[s.screen, s.pad]}>
        <Text style={s.text}>Sign in to add a display.</Text>
        <Button title="Sign in" onPress={() => router.push(loginHref('/add') as Href)} />
      </View>
    );

  const ready = spot && title.trim().length >= 3 && address.trim().length >= 3 && city.trim().length >= 2;
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <Text style={s.h2}>1. Where is it?</Text>
      <Text style={s.dim}>Tap the map on the house, or use your location if you are standing there.</Text>
      <View style={{ height: 320, borderRadius: 12, overflow: 'hidden' }}>
        <Map onPick={pick} picked={spot} zoom={10} />
      </View>
      <Button title="Use my location" ghost onPress={useMyLocation} />

      <Text style={s.h2}>2. What is it?</Text>
      <TextInput style={s.input} placeholder="Name, for example: The Johnson Family Light Show" placeholderTextColor={c.dim} maxLength={80} value={title} onChangeText={setTitle} />
      <TextInput style={s.input} placeholder="Street address" placeholderTextColor={c.dim} maxLength={200} value={address} onChangeText={(t) => { setAddress(t); setSource('pin'); }} />
      <View style={s.row}>
        <TextInput style={[s.input, { flex: 2, minWidth: 160 }]} placeholder="City" placeholderTextColor={c.dim} value={city} onChangeText={setCity} />
        <TextInput style={[s.input, { flex: 1, minWidth: 100 }]} placeholder="ZIP" placeholderTextColor={c.dim} keyboardType="number-pad" maxLength={5} value={zip} onChangeText={setZip} />
      </View>
      <TextInput style={[s.input, { minHeight: 90 }]} multiline placeholder="What should people know? Hours, radio station, best side of the street" placeholderTextColor={c.dim} maxLength={2000} value={description} onChangeText={setDescription} />
      <View style={s.row}>
        {/* Contest entries come from the cities' contest maps, not from posters. */}
        {TAGS.filter((t) => t.key !== 'contest').map((t) => {
          const on = tags.includes(t.key);
          return (
            <Pressable key={t.key} onPress={() => setTags(on ? tags.filter((k) => k !== t.key) : [...tags, t.key])} style={[s.chip, on && s.chipOn]}>
              <Text style={on ? s.btnText : s.dim}>{t.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={s.row}>
        <Switch value={isOwner} onValueChange={setIsOwner} />
        <Text style={s.text}>This is my house</Text>
      </View>

      <Text style={s.h2}>3. Photos</Text>
      <Button title={photos.length ? `${photos.length} photo(s) chosen: change` : 'Choose up to 6 photos'} ghost onPress={choosePhotos} />
      <Text style={s.dim}>Lights only, please: no people, license plates or house interiors.</Text>

      {duplicate && (
        <View style={s.card}>
          <Text style={s.text}>This display is already on the map.</Text>
          <Link href={`/d/${duplicate}`} style={[s.text, { textDecorationLine: 'underline' }]}>Open it to add your photos</Link>
        </View>
      )}
      {error && <Text style={s.error}>{error}</Text>}
      {progress && <Text style={s.dim}>{progress}</Text>}
      <Button title="Post display" busy={busy} disabled={!ready} onPress={submit} />
      <Text style={s.dim}>Your first posts are reviewed before they show on the map.</Text>
    </ScrollView>
  );
}
