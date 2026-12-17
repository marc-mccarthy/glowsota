import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { Icon } from './Icon';
import type { Season } from '@/lib/filters';
import type { LngLat } from '@/lib/geocoder';
import { MIN_QUERY, searchAll, type Suggestion } from '@/lib/search';
import { configured } from '@/lib/supabase';
import { c, s, screenReaderOnly, shadow } from '@/lib/theme';

type Props = {
  /** Results are ranked near here: the map's center. */
  near: LngLat | null;
  onChoose: (s: Suggestion) => void;
  onClear?: () => void;
  /** Tallest the result list may grow before it scrolls. */
  listHeight: number;
  /** On phones the box floats over the top of the map. */
  floating?: boolean;
  /** Read aloud for the box; also keeps each box's list ids apart when more than one is on the page. */
  label?: string;
  placeholder?: string;
  /** The map's season, whose displays the search finds; Christmas when left out. */
  season?: Season;
};

const ICON = { display: 'lights', address: 'pin', place: 'place' } as const;
const MAP_LABEL = 'Search the map';
const idFor = (label: string) => (label === MAP_LABEL ? 'search' : label.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
// React Native's types lack these ARIA props and the listbox role; react-native-web passes them to the page.
const aria = (props: Record<string, string | undefined>) => props as object;

function useDebounced<T>(value: T, ms: number) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return [settled, setSettled] as const;
}

export function SearchBox({ near, onChoose, onClear, listHeight, floating, label = MAP_LABEL, placeholder = 'Search a place, address or display', season }: Props) {
  const listId = `${idFor(label)}-results`;
  const optionId = (i: number) => `${idFor(label)}-option-${i}`;
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [chosen, setChosen] = useState<string | null>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const card = useRef<ComponentRef<typeof View>>(null);
  const client = useQueryClient();
  const q = text.trim();
  const latest = useRef(q);
  useEffect(() => {
    latest.current = q;
  }, [q]);
  const [settled, settleNow] = useDebounced(q, 300);
  // A chosen row's label stays in the box without searching for it again.
  const idle = chosen !== null && q === chosen;
  // Rounded so small pans reuse cached results; about 10 km is close enough to rank by.
  const nearKey = near ? `${near.lat.toFixed(1)},${near.lng.toFixed(1)}` : null;
  const search = (term: string) => ({
    queryKey: ['search', term.toLowerCase(), nearKey, season],
    staleTime: 5 * 60_000,
    queryFn: ({ signal }: { signal: AbortSignal }) => searchAll(term, near, undefined, signal, season),
  });

  const results = useQuery({
    ...search(settled),
    enabled: configured && open && !idle && settled.length >= MIN_QUERY,
    placeholderData: keepPreviousData,
  });
  const typed = q.length >= MIN_QUERY && !idle;
  const rows = typed ? (results.data?.rows ?? []) : [];
  const failed = typed && settled === q && results.isError;
  const ready = typed && settled === q && results.isSuccess && !results.isPlaceholderData && !results.isFetching;
  const waiting = open && typed && !ready && !failed;
  const current = rows[Math.min(active, rows.length - 1)];

  const choose = (row: Suggestion) => {
    setText(row.label);
    setChosen(row.label.trim());
    setOpen(false);
    input.current?.blur();
    onChoose(row);
  };

  // Pressing a row or the clear button must not take focus from the box, or the list would close first.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = card.current as unknown as HTMLElement | null;
    const keep = (e: MouseEvent) => {
      if (e.target !== input.current) e.preventDefault();
    };
    node?.addEventListener('mousedown', keep);
    return () => node?.removeEventListener('mousedown', keep);
  }, []);

  const clear = () => {
    setText('');
    setChosen(null);
    setOpen(true);
    onClear?.();
    input.current?.focus();
  };
  const onKey = (key: string) => {
    if (key === 'ArrowDown') {
      setOpen(true);
      setActive((i) => Math.max(0, Math.min(i + 1, rows.length - 1)));
    } else if (key === 'ArrowUp') setActive((i) => Math.max(0, i - 1));
    else if (key === 'Escape') setOpen(false);
  };
  // Enter pressed before the results arrived chooses the first one when they do.
  const submit = async () => {
    if (ready && current) return choose(current);
    if (!typed || !configured) return;
    settleNow(q);
    // A failure lands in the shared query cache, so the box already shows the error message.
    const found = await client.fetchQuery(search(q)).catch(() => null);
    if (found?.rows[0] && latest.current === q) choose(found.rows[0]);
  };

  const showList = open && rows.length > 0;
  let note: string | null = null;
  if (open && q && !idle) {
    if (!configured) note = 'Search needs the Supabase keys in .env.';
    else if (q.length < MIN_QUERY) note = 'Type at least 3 letters.';
    else if (failed) note = 'Search is not working right now. Check your connection and try again.';
    else if (ready && rows.length === 0) note = `Nothing found for “${q}”. Try a street, a city or a display name.`;
    else if (ready && results.data?.partial) note = 'Some results could not load. Try again in a moment.';
  }
  const count = ready && rows.length ? `${rows.length} ${rows.length === 1 ? 'result' : 'results'}` : '';

  return (
    <View
      ref={card}
      style={[
        { backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: floating ? 24 : 12, overflow: 'hidden' },
        floating && { boxShadow: shadow.high },
      ]}>
      <View style={[s.row, { flexWrap: 'nowrap', gap: 4, paddingLeft: 14 }]}>
        <Icon name="search" color={c.dim} />
        <TextInput
          ref={input}
          value={text}
          onChangeText={(t) => {
            setText(t);
            setChosen(null);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyPress={(e) => onKey(e.nativeEvent.key)}
          onSubmitEditing={submit}
          placeholder={placeholder}
          placeholderTextColor={c.dim}
          accessibilityLabel={label}
          role="combobox"
          aria-expanded={showList}
          {...aria({ 'aria-controls': listId, 'aria-activedescendant': showList && current ? optionId(rows.indexOf(current)) : undefined })}
          autoCorrect={false}
          autoCapitalize="none"
          enterKeyHint="search"
          style={{ flex: 1, minWidth: 0, height: 48, paddingHorizontal: 8, color: c.text, fontSize: 16, outlineOffset: -3 } as object}
        />
        {waiting ? <ActivityIndicator color={c.dim} style={{ width: 44 }} accessibilityLabel="Searching" /> : null}
        {text && !waiting ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={clear} style={{ width: 44, height: 48, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="close" color={c.dim} />
          </Pressable>
        ) : null}
      </View>
      {showList ? (
        <ScrollView
          id={listId}
          {...aria({ role: 'listbox', 'aria-label': 'Search results' })}
          keyboardShouldPersistTaps="handled"
          style={{ maxHeight: listHeight, borderTopWidth: 1, borderColor: c.line }}
          contentContainerStyle={{ paddingVertical: 4 }}>
          {rows.map((row, i) => (
            <Pressable
              key={row.id}
              id={optionId(i)}
              role="option"
              aria-selected={row === current}
              accessibilityLabel={`${row.label}${row.detail ? `, ${row.detail}` : ''}`}
              onPress={() => choose(row)}
              onHoverIn={() => setActive(i)}
              style={[s.row, { flexWrap: 'nowrap', gap: 12, minHeight: 52, paddingHorizontal: 14, paddingVertical: 6 }, row === current && { backgroundColor: c.line }]}>
              <Icon name={ICON[row.kind]} color={row.kind === 'display' ? c.glow : c.dim} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={[s.text, { fontWeight: '600' }]}>{row.label}</Text>
                {row.detail ? <Text numberOfLines={1} style={s.dim}>{row.detail}</Text> : null}
              </View>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      {/* Always in the page, so screen readers announce each change in it. */}
      <Text
        aria-live="polite"
        style={note ? [s.dim, { paddingHorizontal: 16, paddingVertical: 12, lineHeight: 18, borderTopWidth: 1, borderColor: c.line }] : screenReaderOnly}>
        {note ?? count}
      </Text>
    </View>
  );
}
