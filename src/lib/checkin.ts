/** What check_in did: a dark report from one stranger waits until more people agree. */
export type CheckInResult = 'lit' | 'dark' | 'dark_pending';

const MESSAGES: Record<CheckInResult, string> = {
  lit: 'Thanks: marked lit tonight.',
  dark: 'Thanks: marked dark tonight.',
  dark_pending: 'Thanks. It shows as dark once more people say so.',
};

export const checkInMessage = (result: CheckInResult) => MESSAGES[result];

const ERRORS: Record<string, string> = {
  'too far from display': 'Check in when you are at the display. Your location shows you more than 500 feet away; if you are there, wait a moment for it to settle and try again.',
  'already checked in': 'You already checked in here in the last 6 hours.',
};

export const checkInError = (message: string) => ERRORS[message] ?? message;
