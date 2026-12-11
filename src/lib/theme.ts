import { StyleSheet } from 'react-native';

import { c, night } from './colors';

export { c, night };

export const shadow = {
  low: '0 2px 8px rgba(0, 0, 0, 0.45)',
  high: '0 4px 16px rgba(0, 0, 0, 0.45)',
};

/** Read by screen readers, not shown. */
export const screenReaderOnly = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 } as const;

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.bg },
  pad: { padding: 16, gap: 12, maxWidth: 720, width: '100%', alignSelf: 'center' },
  h1: { color: c.text, fontSize: 24, fontWeight: '700' },
  h2: { color: c.text, fontSize: 17, fontWeight: '600' },
  text: { color: c.text, fontSize: 15, lineHeight: 21 },
  dim: { color: c.dim, fontSize: 13 },
  card: { backgroundColor: c.card, borderRadius: 12, padding: 12, gap: 8, borderWidth: 1, borderColor: c.line },
  input: { backgroundColor: c.card, color: c.text, borderRadius: 10, borderWidth: 1, borderColor: c.line, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  btn: { backgroundColor: c.glow, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  btnDanger: { backgroundColor: c.danger },
  btnText: { color: c.onGlow, fontWeight: '700', fontSize: 15 },
  btnGhost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: c.line },
  btnGhostOn: { borderColor: c.glow, backgroundColor: 'rgba(255,209,102,0.14)' },
  btnGhostText: { color: c.text, fontWeight: '600', fontSize: 14 },
  chip: { borderRadius: 999, borderWidth: 1, borderColor: c.line, paddingHorizontal: 10, paddingVertical: 6 },
  chipOn: { backgroundColor: c.glow, borderColor: c.glow },
  error: { color: c.danger, fontSize: 14 },
  link: { color: c.text, textDecorationLine: 'underline' },
});
