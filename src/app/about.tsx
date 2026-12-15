import { ScrollView, Text } from 'react-native';

import { s } from '@/lib/theme';
import { useTabTitle } from '@/lib/tabTitle';

const CONTACT = process.env.EXPO_PUBLIC_CONTACT_EMAIL;

export default function About() {
  useTabTitle('About and rules');
  return (
    // The page has nothing focusable to scroll to, so on a short screen the scroll area itself takes Tab.
    <ScrollView role="region" aria-label="About and rules" tabIndex={0} keyboardShouldPersistTaps="handled" style={s.screen} contentContainerStyle={s.pad}>
      <Text style={s.h1}>Lit & Found beta</Text>
      <Text style={s.text}>A shared map of holiday lights: find displays near you, plan a lights route, add the displays you know, and tap Lit tonight when you pass one.</Text>
      <Text style={s.h2}>Rules</Text>
      <Text style={s.text}>Post only light displays that are meant to be seen from the street. No photos of people, license plates or the inside of homes. No harassment, spam or offensive content: it is removed and the account is closed.</Text>
      <Text style={s.h2}>Is your home listed and you want it gone?</Text>
      <Text style={s.text}>Open the listing, choose Report this listing, then This is my home, remove it. It is hidden at once and stays off the map.</Text>
      <Text style={s.h2}>Visiting</Text>
      <Text style={s.text}>Stay on the street, keep driveways clear, and treat lights-off as closed.</Text>
      <Text style={s.h2}>Privacy</Text>
      <Text style={s.text}>Your email is used only to sign you in, and nobody else can see it. Check-in locations are never stored. To keep the map safe, new listings, photos and comments are checked automatically by the OpenAI moderation service, which sees only the post itself, never your email or account.</Text>
      <Text style={s.h2}>Contact</Text>
      <Text style={s.text}>{CONTACT ? `${CONTACT}. ` : ''}Reports are reviewed within 24 hours. To delete your account and everything you posted, open your profile and choose Delete my account.</Text>
      <Text style={s.dim}>Map data from OpenStreetMap, tiles by OpenFreeMap.</Text>
    </ScrollView>
  );
}
