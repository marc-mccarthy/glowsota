/** A report's reason as the moderator reads it; the database keeps the code. */
export const REASON_WORDS: Record<string, string> = {
  not_lit_up: 'Not lit up',
  wrong_address: 'Wrong address',
  my_home_remove: 'Homeowner asks to remove their home',
  offensive: 'Offensive',
  spam: 'Spam',
  safety: 'Safety concern',
};

const WORD: Record<string, string> = { display: 'Listing', photo: 'Photo', comment: 'Comment', user: 'Person', tour: 'Tour' };

/**
 * A report card's lines from `admin_queue`'s detail, "<type>: <name>" and then the reporter's note:
 * what was reported, its name, the note, and the person's handle for a report on a person.
 */
export function reportCard(type: string, detail: string) {
  const [first, ...rest] = detail.split('\n');
  const prefix = `${type}: `;
  const name = first.startsWith(prefix) ? first.slice(prefix.length) : null;
  const word = WORD[type] ?? type;
  const what = !name ? `${word}, no longer there` : type === 'photo' ? `Photo on ${name}` : `${word}: ${name}`;
  return { what, name, note: rest.join('\n') || null, handle: type === 'user' ? name : null };
}
