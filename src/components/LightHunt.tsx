import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type Href, router } from 'expo-router';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, type HostInstance, Pressable, ScrollView, Text, TextInput, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NightButton } from '@/components/NightButton';
import { useAnnounce } from '@/lib/announce';
import { readTrip, TRIP_KEY } from '@/lib/drive';
import { moveFocus } from '@/lib/focus';
import {
  carCode, claimHouse, cleanCode, cleanNames, codeSize, favoriteChoices, finish, type Hunt, HUNT_KEY, isCode, item, lastClaimer, lineCount,
  mark, MAX_NAME, MAX_PLAYERS, type Mode, MODES, newCode, nameSize, newHunt, pickedIds, pickFavorite, pictureSize, readHunt, type Size, starFavorites, undoHouse,
} from '@/lib/hunt';
import { useReducedMotion } from '@/lib/motion';
import { loginHref } from '@/lib/next';
import type { RouteStop } from '@/lib/route';
import { visitorSession } from '@/lib/stars';
import { night } from '@/lib/theme';
import { useTabTitle } from '@/lib/tabTitle';

const text = { color: night.text, fontSize: 17, lineHeight: 24 };
const dim = { color: night.dim, fontSize: 15, lineHeight: 21 };
const h1 = { color: night.text, fontSize: 26, fontWeight: '700' as const, lineHeight: 32 };
const card: ViewStyle = { backgroundColor: night.card, borderColor: night.line, borderWidth: 1, borderRadius: 16, padding: 16, gap: 10 };
const wrap: ViewStyle = { flexDirection: 'row', flexWrap: 'wrap', gap: 10 };

type KeyEvent = { nativeEvent: { key?: string }; preventDefault: () => void };

// The web's Pressable answers Space only on buttons; a checkbox or radio is pressed with Space as well.
const spacePresses = (press: () => void) => ({
  onKeyDown: (e: KeyEvent) => {
    if (e.nativeEvent.key !== ' ') return;
    e.preventDefault();
    press();
  },
});

const STEP: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

/** A radio's keys: Space presses it, and the arrow keys hand `go` the next or previous choice, which picks and focuses it. */
function radioKey(e: KeyEvent, i: number, count: number, press: () => void, go: (i: number) => void) {
  const key = e.nativeEvent.key ?? '';
  if (key === ' ') {
    e.preventDefault();
    return press();
  }
  const step = STEP[key];
  if (!step) return;
  e.preventDefault();
  go((i + step + count) % count);
}

const keep = (hunt: Hunt | null) =>
  (hunt ? AsyncStorage.setItem(HUNT_KEY, JSON.stringify(hunt)) : AsyncStorage.removeItem(HUNT_KEY)).catch((e) =>
    console.error('Could not keep the light hunt on this phone', e),
  );

/** The game, kept only on this phone. */
function useHunt() {
  const client = useQueryClient();
  const hunt = useQuery({
    queryKey: [HUNT_KEY],
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    queryFn: async () => readHunt(await AsyncStorage.getItem(HUNT_KEY)),
  });
  const save = (next: Hunt | null) => {
    client.setQueryData([HUNT_KEY], next);
    void keep(next);
  };
  return { hunt, save };
}

function leave() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

/** Kids' light hunt: cards of things to spot from the back seat, on the phone only. */
export function LightHunt() {
  useTabTitle('Light hunt');
  const insets = useSafeAreaInsets();
  const { hunt, save } = useHunt();
  const trip = useQuery({
    queryKey: [TRIP_KEY],
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    queryFn: async () => readTrip(await AsyncStorage.getItem(TRIP_KEY)),
  });
  const stops = trip.data?.stops ?? [];
  const back = useRef<HostInstance>(null);
  const view = hunt.isPending ? 'loading' : hunt.isError ? 'error' : !hunt.data ? 'setup' : hunt.data.ended ? 'end' : 'play';
  const shown = useRef(view);
  // Start, Finish, Keep playing and New hunt each replace the screen they sit on, so focus goes to the top of the new one.
  useEffect(() => {
    if (shown.current === view) return;
    if (shown.current !== 'loading') moveFocus(back.current);
    shown.current = view;
  }, [view]);

  let body: ReactNode;
  if (hunt.isPending) {
    body = (
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }} aria-live="polite">
        <ActivityIndicator color={night.glow} />
        <Text style={dim}>Loading the hunt…</Text>
      </View>
    );
  } else if (hunt.isError) {
    body = (
      <>
        <Text role="alert" style={text}>Could not read the hunt kept on this phone.</Text>
        <NightButton title="New hunt" primary label="Start a new hunt" onPress={() => save(null)} />
      </>
    );
  } else if (!hunt.data) body = <Setup stops={stops} onStart={save} />;
  else if (hunt.data.ended) body = <End hunt={hunt.data} onChange={save} />;
  else body = <Play hunt={hunt.data} stops={stops} onChange={save} />;

  return (
    <View style={{ flex: 1, backgroundColor: night.bg }} testID="light-hunt">
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingTop: 16 + insets.top, paddingBottom: 16 + insets.bottom, gap: 14, maxWidth: 560, width: '100%', alignSelf: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Text role="heading" aria-level={1} style={h1}>Light hunt</Text>
          <NightButton ref={back} title="Back" label="Back: leave the light hunt" onPress={leave} />
        </View>
        {body}
      </ScrollView>
    </View>
  );
}

function Setup({ stops, onStart }: { stops: RouteStop[]; onStart: (hunt: Hunt) => void }) {
  const [names, setNames] = useState(['']);
  const [mode, setMode] = useState<Mode>('race');
  const modeRefs = useRef<(HostInstance | null)[]>([]);
  const goMode = (j: number) => {
    setMode(MODES[j].mode);
    moveFocus(modeRefs.current[j] ?? null);
  };
  const [size, setSize] = useState<Size>(3);
  const [mine] = useState(() => newCode());
  const [theirs, setTheirs] = useState('');
  const [error, setError] = useState<string | null>(null);
  const players = cleanNames(names);
  const onTheirs = mode === 'car' && isCode(theirs);
  const code = onTheirs ? theirs : carCode(mine, size);
  const mineShown = carCode(mine, size);

  const start = () => {
    if (!players.length) return setError('Add at least one player.');
    if (mode === 'car' && theirs && !isCode(theirs)) return setError('A code has 4 letters and a 3 or 4, like ABCD3.');
    onStart(newHunt(mode, onTheirs ? codeSize(theirs) : size, code, players, favoriteChoices(stops)));
  };
  const setName = (i: number, value: string) => setNames((now) => now.map((n, j) => (j === i ? value : n)));

  return (
    <>
      <Text style={text}>Spot things in the lights and mark them on your card. Names stay on this phone.</Text>

      <View style={card} role="group" aria-label="Who's playing?">
        <Text style={[text, { fontWeight: '700' }]}>Who&apos;s playing?</Text>
        <Text style={dim}>The kids in the back. The driver doesn&apos;t play.</Text>
        {names.map((n, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <TextInput
              // Only "+ Add a player" adds a box after the first, so a new box takes the typing.
              autoFocus={i > 0}
              value={n}
              onChangeText={(v) => setName(i, v)}
              maxLength={MAX_NAME}
              placeholder={`Player ${i + 1} first name`}
              placeholderTextColor={night.dim}
              accessibilityLabel={`Player ${i + 1} first name`}
              autoCapitalize="words"
              autoComplete="off"
              style={{ flex: 1, minHeight: 56, borderRadius: 14, borderWidth: 1, borderColor: night.line, backgroundColor: night.bg, color: night.text, fontSize: 18, paddingHorizontal: 14 }}
            />
            {names.length > 1 ? (
              <NightButton title="✕" label={`Remove player ${i + 1}`} onPress={() => setNames((now) => now.filter((_, j) => j !== i))} />
            ) : null}
          </View>
        ))}
        {names.length < MAX_PLAYERS ? <NightButton title="+ Add a player" onPress={() => setNames((now) => [...now, ''])} /> : null}
      </View>

      <View style={card} role="radiogroup" aria-label="How to play">
        <Text style={[text, { fontWeight: '700' }]}>How to play</Text>
        {MODES.map((m, i) => (
          <Pressable
            key={m.mode}
            ref={(el) => { modeRefs.current[i] = el; }}
            role="radio"
            aria-checked={mode === m.mode}
            // One Tab stop for the group, on the chosen mode; the arrow keys move between them.
            tabIndex={mode === m.mode ? 0 : -1}
            accessibilityLabel={`${m.name}: ${m.about}`}
            onPress={() => setMode(m.mode)}
            onKeyDown={(e: KeyEvent) => radioKey(e, i, MODES.length, () => setMode(m.mode), goMode)}
            style={{ minHeight: 56, borderRadius: 14, borderWidth: 1, borderColor: mode === m.mode ? night.glow : night.line, padding: 12, gap: 2 }}>
            <Text style={[text, { fontWeight: '700' }]}>{mode === m.mode ? '● ' : '○ '}{m.name}</Text>
            <Text style={dim}>{m.about}</Text>
          </Pressable>
        ))}
      </View>

      {mode === 'car' ? (
        <View style={card} testID="hunt-code">
          <Text style={dim}>Your code</Text>
          <Text style={{ color: night.glow, fontSize: 36, fontWeight: '700', letterSpacing: 6 }} accessibilityLabel={`Your code: ${[...mineShown].join(' ')}`}>{mineShown}</Text>
          <Text style={dim}>Read it to the other car, or type theirs. Only one car types a code. Player 1 in each car gets the same card.</Text>
          <TextInput
            value={theirs}
            onChangeText={(v) => setTheirs(cleanCode(v))}
            placeholder="Their code"
            placeholderTextColor={night.dim}
            accessibilityLabel="The other car's code"
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect={false}
            style={{ minHeight: 56, borderRadius: 14, borderWidth: 1, borderColor: night.line, backgroundColor: night.bg, color: night.text, fontSize: 22, letterSpacing: 4, paddingHorizontal: 14 }}
          />
          <Text style={text} testID="hunt-code-used">
            {onTheirs ? `Playing on their code, ${codeSize(theirs)} × ${codeSize(theirs)}. They don't type yours.` : 'Playing on your code. The other car types it.'}
          </Text>
        </View>
      ) : null}

      {mode !== 'house' && !onTheirs ? (
        <View style={[wrap, { flexWrap: 'nowrap' }]} role="group" aria-label="Card size">
          <NightButton title="3 × 3 · Easier" selected={size === 3} style={{ flex: 1 }} onPress={() => setSize(3)} />
          <NightButton title="4 × 4 · Harder" selected={size === 4} style={{ flex: 1 }} onPress={() => setSize(4)} />
        </View>
      ) : null}

      {error ? <Text role="alert" style={{ color: night.danger, fontSize: 15 }}>{error}</Text> : null}
      <NightButton title="Start the hunt" primary onPress={start} />
    </>
  );
}

/** A short pop when a line is made; still with reduced motion. Read out by the live region around it. */
function Cheer({ message, reduced }: { message: string; reduced: boolean }) {
  const [scale] = useState(() => new Animated.Value(reduced ? 1 : 0.85));
  useEffect(() => {
    if (reduced) return scale.setValue(1);
    Animated.timing(scale, { toValue: 1, duration: 200, useNativeDriver: false }).start();
  }, [message, reduced, scale]);
  return (
    <Animated.View style={[card, { borderColor: night.glow, transform: [{ scale }] }]}>
      <Text style={{ color: night.glow, fontSize: 24, fontWeight: '700', textAlign: 'center' }} testID="hunt-cheer">{message}</Text>
    </Animated.View>
  );
}

function Play({ hunt, stops, onChange }: { hunt: Hunt; stops: RouteStop[]; onChange: (hunt: Hunt) => void }) {
  // Read here, long before the first cheer, so a cheer never starts its pop before the setting is known.
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(0);
  const [cardWidth, setCardWidth] = useState(0);
  // Counted, so a second line in a row pops again.
  const [cheer, setCheer] = useState<{ message: string; n: number } | null>(null);
  useAnnounce(cheer?.message ?? null, cheer?.n);
  const done = <NightButton title="Finish the hunt" onPress={() => onChange(finish(hunt, stops))} />;

  if (hunt.mode === 'house') {
    const who = hunt.names[hunt.turn];
    const last = lastClaimer(hunt);
    return (
      <>
        <View style={card}>
          <Text style={dim}>That&apos;s my house</Text>
          <Text style={{ color: night.glow, fontSize: 30, fontWeight: '700', lineHeight: 36 }} aria-live="polite" testID="hunt-turn">{who}&apos;s turn</Text>
          <Text style={text}>{who} claims the next lit house.</Text>
        </View>
        <NightButton title={`${who} claims it`} primary label={`${who} claims it: the next house`} onPress={() => onChange(claimHouse(hunt))} />
        {last !== null ? <NightButton title="Undo" label={`Undo ${hunt.names[last]}'s last claim`} onPress={() => onChange(undoHouse(hunt))} /> : null}
        <View style={card} role="list" aria-label="Houses claimed">
          {hunt.names.map((n, i) => (
            <Text key={i} role="listitem" style={text}>{n}: {hunt.houses[i]} {hunt.houses[i] === 1 ? 'house' : 'houses'}</Text>
          ))}
        </View>
        {done}
      </>
    );
  }

  const index = Math.min(shown, hunt.cards.length - 1);
  const owner = hunt.mode === 'together' ? 'Everyone' : hunt.names[index];
  const marks = hunt.marks[index];
  const tap = (square: number) => {
    const next = mark(hunt, index, square);
    const made = lineCount(next.marks[index], hunt.size) > lineCount(marks, hunt.size);
    const n = (cheer?.n ?? 0) + 1;
    if (next.winner !== null && hunt.winner === null) setCheer({ message: `${hunt.names[next.winner]} wins! First line.`, n });
    else if (made) setCheer({ message: `${owner === 'Everyone' ? 'A' : `${owner} got a`} line!`, n });
    else setCheer(null);
    onChange(next);
  };
  const rows = [...Array(hunt.size).keys()];
  const picture = pictureSize(cardWidth, hunt.size);

  return (
    <>
      {hunt.mode === 'car' ? <Text style={dim} testID="hunt-car-code">Racing the other car · code {hunt.code}</Text> : null}
      {hunt.cards.length > 1 ? (
        <View style={wrap} role="group" aria-label="Whose card">
          {hunt.names.map((n, i) => (
            <NightButton key={i} title={n} label={`${n}'s card`} selected={i === index} onPress={() => (setShown(i), setCheer(null))} />
          ))}
        </View>
      ) : null}
      {hunt.winner !== null ? <Text style={[text, { color: night.glow, fontWeight: '700' }]} testID="hunt-winner">🏆 {hunt.names[hunt.winner]} got the first line</Text> : null}
      <Text role="heading" aria-level={2} style={[text, { fontWeight: '700' }]}>{owner === 'Everyone' ? "Everyone's card" : `${owner}'s card`}</Text>
      <View style={{ gap: 6 }} testID="hunt-card" onLayout={(e) => setCardWidth(e.nativeEvent.layout.width)}>
        {rows.map((r) => (
          <View key={r} style={{ flexDirection: 'row', gap: 6 }}>
            {rows.map((col) => {
              const square = r * hunt.size + col;
              const thing = item(hunt.cards[index][square]);
              const on = marks.includes(square);
              return (
                <Pressable
                  key={col}
                  role="checkbox"
                  aria-checked={on}
                  accessibilityLabel={thing?.name ?? 'Unknown'}
                  onPress={() => tap(square)}
                  {...spacePresses(() => tap(square))}
                  style={{
                    flex: 1, aspectRatio: 1, minHeight: 56, borderRadius: 12, borderWidth: on ? 2 : 1, paddingVertical: 4, paddingHorizontal: 2, gap: 2,
                    alignItems: 'center', justifyContent: 'center',
                    borderColor: on ? night.glow : night.line, backgroundColor: on ? 'rgba(201,154,58,0.22)' : night.card,
                  }}>
                  <Text style={{ fontSize: picture, lineHeight: Math.round(picture * 1.2), opacity: on ? 0.55 : 1 }} aria-hidden>{thing?.picture}</Text>
                  <Text numberOfLines={2} style={{ color: night.text, fontSize: nameSize(cardWidth, hunt.size, thing?.name ?? ''), lineHeight: hunt.size === 3 ? 16 : 15, textAlign: 'center' }} aria-hidden>
                    {thing?.name}
                  </Text>
                  {on ? <Text style={{ position: 'absolute', top: 4, right: 4, color: night.glow, fontSize: 13, fontWeight: '700', lineHeight: 16 }} aria-hidden>✓</Text> : null}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
      {/* One live region that stays on the page, so each new cheer put inside it is read out. */}
      <View role="status" accessibilityLiveRegion="polite" testID="hunt-cheers">{cheer ? <Cheer key={cheer.n} message={cheer.message} reduced={reduced} /> : null}</View>
      {done}
    </>
  );
}

function End({ hunt, onChange }: { hunt: Hunt; onChange: (hunt: Hunt | null) => void }) {
  const choices = hunt.choices;
  const picked = pickedIds(hunt);
  const favoriteRefs = useRef<Record<number, (HostInstance | null)[]>>({});
  const goFavorite = (p: number, j: number) => {
    onChange(pickFavorite(hunt, p, choices[j].id));
    moveFocus(favoriteRefs.current[p]?.[j] ?? null);
  };
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; error: boolean; picks: string } | null>(null);
  const picks = picked.join();
  // A changed pick makes the button ready again for the new set.
  const starred = note !== null && !note.error && note.picks === picks;

  const star = async () => {
    setBusy(true);
    setNote(null);
    try {
      const session = await visitorSession();
      if (!session) return void router.push(loginHref('/hunt') as Href);
      await starFavorites(picked, session.user.id);
      setNote({ text: `Starred ${picked.length === 1 ? 'your favorite' : `all ${picked.length} favorites`}.`, error: false, picks });
    } catch (e) {
      setNote({ text: e instanceof Error ? e.message : String(e), error: true, picks });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {hunt.mode === 'house' ? (
        <View style={card} role="list" aria-label="Houses claimed">
          {hunt.names.map((n, i) => <Text key={i} role="listitem" style={text}>{n}: {hunt.houses[i]} {hunt.houses[i] === 1 ? 'house' : 'houses'}</Text>)}
        </View>
      ) : hunt.winner !== null ? (
        <Text style={[text, { color: night.glow, fontWeight: '700' }]}>🏆 {hunt.names[hunt.winner]} got the first line</Text>
      ) : null}

      <Text role="heading" aria-level={2} style={[text, { fontWeight: '700' }]}>Pick a favorite stop</Text>
      {choices.length ? hunt.names.map((n, p) => (
        <View key={p} style={card} role="radiogroup" aria-label={`${n}'s favorite`}>
          <Text style={[text, { fontWeight: '700' }]}>{n}</Text>
          <View style={wrap}>
            {choices.map((s, i) => {
              const on = hunt.favorites[p] === s.id;
              const tabStop = choices.some((c) => c.id === hunt.favorites[p]) ? on : i === 0;
              return (
                <Pressable
                  key={s.id}
                  ref={(el) => { (favoriteRefs.current[p] ??= [])[i] = el; }}
                  role="radio"
                  aria-checked={on}
                  tabIndex={tabStop ? 0 : -1}
                  onPress={() => onChange(pickFavorite(hunt, p, on ? null : s.id))}
                  onKeyDown={(e: KeyEvent) => radioKey(e, i, choices.length, () => onChange(pickFavorite(hunt, p, on ? null : s.id)), (j) => goFavorite(p, j))}
                  style={{ minHeight: 56, borderRadius: 999, borderWidth: 1, borderColor: on ? night.glow : night.line, backgroundColor: on ? 'rgba(201,154,58,0.22)' : night.card, paddingHorizontal: 14, justifyContent: 'center' }}>
                  <Text style={{ color: night.text, fontSize: 16 }}>{on ? '★ ' : ''}{s.name}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      )) : <Text style={dim}>Favorites come from a route. Start one from Tonight or the route planner next time.</Text>}

      {picked.length ? (
        <View style={card}>
          <Text style={dim}>For the grown-up: stars go on your account, so the kids never star on their own.</Text>
          <NightButton
            title={`Star ${picked.length === 1 ? 'the favorite' : `${picked.length} favorites`}`}
            label={`Star ${picked.length === 1 ? 'the picked display' : `the ${picked.length} picked displays`} on your account`}
            primary busy={busy} disabled={starred} onPress={() => void star()}
          />
        </View>
      ) : null}
      {note && (note.error || starred) ? <Text role={note.error ? 'alert' : 'status'} style={note.error ? { color: night.danger, fontSize: 15 } : text}>{note.text}</Text> : null}

      <View style={[wrap, { flexWrap: 'nowrap' }]}>
        <NightButton title="Keep playing" style={{ flex: 1 }} onPress={() => onChange({ ...hunt, ended: false })} />
        <NightButton title="New hunt" style={{ flex: 1 }} label="Start a new hunt" onPress={() => onChange(null)} />
      </View>
    </>
  );
}
