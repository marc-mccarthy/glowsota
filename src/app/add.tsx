import { useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { type Href, Link, router } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, type StyleProp, Text, TextInput, type TextInputProps, View, type ViewStyle } from 'react-native';

import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { LightsTimes } from '@/components/LightsTimes';
import Map from '@/components/Map';
import { SearchBox } from '@/components/SearchBox';
import { type AddForm, afterLookup, type Kind, missing, type NearestAddress, postDisplay, searchedChoice } from '@/lib/addDisplay';
import { HOURS_MAX } from '@/lib/claims';
import { toggleTag } from '@/lib/filters';
import { loginHref } from '@/lib/next';
import type { Suggestion } from '@/lib/search';
import { hasEmail, supabase, useSession } from '@/lib/supabase';
import { c, s } from '@/lib/theme';
import type { LngLat } from '@/lib/geocoder';
import { METRO, TAGS } from '@/lib/types';
import { uploadPhoto } from '@/lib/upload';
import { useTabTitle } from '@/lib/tabTitle';

const MAX_PHOTOS = 6;
const EMPTY: AddForm = { spot: null, title: '', description: '', address: '', city: '', zip: '', source: 'pin', tags: ['drive_by', 'free'], hours: '', times: { on: null, off: null }, typed: false };
const METRO_CENTER: LngLat = { lng: METRO.center[0], lat: METRO.center[1] };

async function nearestAddress(lng: number, lat: number) {
  const { data, error } = await supabase.rpc('nearest_address', { p_lng: lng, p_lat: lat });
  if (error) throw error;
  return (data as NearestAddress[] | null)?.[0];
}

function KindQuestion({ choose }: { choose: (k: Kind) => void }) {
  return (
    <View style={[s.screen, s.pad]}>
      <Text style={s.h2}>What are you adding?</Text>
      <Button title="My house" onPress={() => choose('mine')} />
      <Button title="A place I saw" ghost onPress={() => choose('seen')} />
      <Text style={s.dim}>Share only what anyone can see from the street.</Text>
    </View>
  );
}

export default function AddScreen() {
  useTabTitle('Add a display');
  const session = useSession();
  const qc = useQueryClient();
  const [kind, setKind] = useState<Kind | null>(null);
  const [form, setForm] = useState<AddForm>(EMPTY);
  const [photos, setPhotos] = useState<ImagePicker.ImagePickerAsset[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ lng: number; lat: number; zoom: number } | null>(null);
  const [center, setCenter] = useState<LngLat>(METRO_CENTER);
  const lookup = useRef(0);
  const set = (part: Partial<AddForm>) => setForm((f) => ({ ...f, ...part }));

  async function place(lng: number, lat: number, snap: boolean) {
    set({ spot: { lng, lat }, source: 'pin' });
    const mine = ++lookup.current;
    try {
      const hit = await nearestAddress(lng, lat);
      if (mine !== lookup.current) return;
      setError(null);
      setForm((f) => afterLookup(f, { lng, lat }, hit, snap));
    } catch {
      if (mine === lookup.current) setError('The address could not be looked up. Type it in below.');
    }
  }

  async function useMyLocation() {
    setError(null);
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return setError('Location permission was not given. Search the address or tap the map instead.');
    try {
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      // Standing at your own house, snap to its address; from the sidewalk, the nearest address is often the wrong house.
      await place(pos.coords.longitude, pos.coords.latitude, kind === 'mine');
    } catch {
      setError('Your location could not be found. Search the address or tap the map instead.');
    }
  }

  async function chooseSearched(p: Suggestion) {
    const choice = searchedChoice(p);
    if ('focus' in choice) return setFocus(choice.focus);
    set({ ...choice.fill, addressAt: choice.at });
    await place(choice.at.lng, choice.at.lat, true);
  }

  function addPhotos(res: ImagePicker.ImagePickerResult) {
    if (!res.canceled) setPhotos((now) => [...now, ...res.assets].slice(0, MAX_PHOTOS));
  }

  async function choosePhotos() {
    setError(null);
    const room = MAX_PHOTOS - photos.length;
    try {
      addPhotos(await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: room, quality: 1 }));
    } catch {
      setError('Your photos could not be opened. Try again, or take a photo instead.');
    }
  }

  async function takePhoto() {
    setError(null);
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return setError('Camera permission was not given. Choose photos from your library instead.');
      addPhotos(await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 }));
    } catch {
      setError('The camera could not be opened. Choose photos from your library instead.');
    }
  }

  async function submit() {
    if (!hasEmail(session) || missing(form)) return;
    setBusy(true);
    setError(null);
    setDuplicate(null);
    try {
      setProgress('Saving the display');
      const row = await postDisplay(supabase, form, kind === 'mine');
      let failed = 0;
      for (const [i, a] of photos.entries()) {
        setProgress(`Uploading photo ${i + 1} of ${photos.length}`);
        try {
          await uploadPhoto(row.id, a);
        } catch {
          failed += 1;
        }
      }
      await qc.invalidateQueries({ queryKey: ['pins'] });
      if (failed) alert(`${failed} photo(s) did not upload. You can add them from the display page.`);
      router.replace(`/d/${row.slug}`);
    } catch (e) {
      const err = e as { message?: string; duplicate?: string };
      if (err.duplicate) setDuplicate(err.duplicate);
      else setError(String(err.message ?? e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  if (session === undefined) return <View style={[s.screen, s.pad]}><ActivityIndicator color={c.glow} accessibilityLabel="Loading" /></View>;
  if (!hasEmail(session))
    return (
      <View style={[s.screen, s.pad]}>
        <Text style={s.text}>Sign in to add a display.</Text>
        <Button title="Sign in" onPress={() => router.push(loginHref('/add') as Href)} />
      </View>
    );
  if (!kind) return <KindQuestion choose={setKind} />;

  const mine = kind === 'mine';
  const need = missing(form);
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <View style={s.row}>
        <Text style={s.dim}>Adding: {mine ? 'My house' : 'A place I saw'}</Text>
        <Chip label="Change" a11y="Change what you are adding" onPress={() => setKind(null)} />
      </View>
      <Text style={s.h2}>1. Where is it?</Text>
      <SearchBox near={form.spot ?? center} onChoose={chooseSearched} listHeight={240} label="Search the address" placeholder="Find the address" />
      {mine && <Button title="Use my location" ghost onPress={useMyLocation} />}
      <Text style={s.dim}>Then tap the map or drag the pin onto the house.</Text>
      <View style={{ height: 320, borderRadius: 12, overflow: 'hidden' }}>
        <Map onPick={(lng, lat) => place(lng, lat, false)} onMoveEnd={(v) => setCenter({ lng: v.lng, lat: v.lat })} picked={form.spot} focus={focus} zoom={10} />
      </View>
      {!mine && <Button title="Use my location" ghost onPress={useMyLocation} />}

      <Text style={s.h2}>2. What is it?</Text>
      <Field label="Name" placeholder="Name, for example: The Johnson Family Light Show" maxLength={80} value={form.title} onChangeText={(title) => set({ title })} />
      <Field label="Street address" placeholder="For example: 123 Main St" maxLength={200} value={form.address} onChangeText={(address) => set({ address, source: 'pin', typed: address.trim() !== '' })} />
      <View style={[s.row, { alignItems: 'flex-end' }]}>
        <Field box={{ flex: 2, minWidth: 160 }} label="City" placeholder="For example: Minneapolis" value={form.city} onChangeText={(city) => set({ city })} />
        <Field box={{ flex: 1, minWidth: 100 }} label="ZIP" placeholder="55401" keyboardType="number-pad" maxLength={5} value={form.zip} onChangeText={(zip) => set({ zip })} />
      </View>
      <Field
        label="Description"
        style={{ minHeight: 90 }}
        multiline
        placeholder={mine ? 'Tell visitors about your lights: radio station, best side of the street' : 'What should people know? Radio station, best side of the street'}
        maxLength={2000}
        value={form.description}
        onChangeText={(description) => set({ description })}
      />
      <Field label="Hours" placeholder="Hours, for example: 5 to 10 pm nightly" maxLength={HOURS_MAX} value={form.hours} onChangeText={(hours) => set({ hours })} />
      <LightsTimes value={form.times} onChange={(times) => set({ times })} />
      <View style={s.row}>
        {/* Contest entries come from the cities' contest maps, not from posters. */}
        {TAGS.filter((t) => t.key !== 'contest').map((t) => {
          const on = form.tags.includes(t.key);
          return <Chip key={t.key} label={t.label} on={on} onPress={() => set({ tags: toggleTag(form.tags, t.key) })} />;
        })}
      </View>

      <Text style={s.h2}>3. Photos</Text>
      {photos.length > 0 && (
        <View style={s.row}>
          {photos.map((p, i) => (
            <Pressable key={p.uri} accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`} onPress={() => setPhotos(photos.filter((x) => x !== p))} style={{ minWidth: 44, minHeight: 44 }}>
              <Image source={{ uri: p.uri }} style={{ width: 72, height: 72, borderRadius: 8 }} />
            </Pressable>
          ))}
        </View>
      )}
      {photos.length > 0 && <Text style={s.dim}>Tap a photo to remove it.</Text>}
      {photos.length < MAX_PHOTOS && (
        <View style={s.row}>
          <Button title="Take a photo" ghost onPress={takePhoto} />
          <Button title={photos.length ? 'Add more photos' : `Choose up to ${MAX_PHOTOS} photos`} ghost onPress={choosePhotos} />
        </View>
      )}
      <Text style={s.dim}>Lights only, please: no people, license plates or house interiors.</Text>

      {duplicate && (
        <View style={s.card} role="alert">
          <Text style={s.text}>This display is already on the map.</Text>
          <Link href={`/d/${duplicate}`} style={[s.text, { textDecorationLine: 'underline' }]}>Open it to add your photos</Link>
        </View>
      )}
      {error && <Text style={s.error} role="alert">{error}</Text>}
      {need && (form.spot || form.title) ? <Text style={s.dim}>{need}</Text> : null}
      {/* The status region waits on the page, so each step put in it is read out; it adds no gap while empty. */}
      <View>
        <View role="status">{progress ? <Text style={[s.dim, { marginBottom: 12 }]}>{progress}</Text> : null}</View>
        <Button title="Post display" busy={busy} disabled={!!need} onPress={submit} />
      </View>
      <Text style={s.dim}>Your first posts are reviewed before they show on the map.</Text>
      {mine && <Text style={s.dim}>Once it is on the map, claim it from its page with a code photo to get the nightly on and off switch.</Text>}
    </ScrollView>
  );
}

/** A text field with its name shown above it, since a placeholder vanishes once someone types. */
function Field({ label, box, style, ...input }: TextInputProps & { label: string; box?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ gap: 4 }, box]}>
      {/* The input carries the same name, so a screen reader says it once. */}
      <Text aria-hidden style={[s.text, { fontWeight: '600' }]}>{label}</Text>
      <TextInput accessibilityLabel={label} placeholderTextColor={c.dim} style={[s.input, style]} {...input} />
    </View>
  );
}
