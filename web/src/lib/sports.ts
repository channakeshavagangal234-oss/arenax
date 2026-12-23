/** Icons and playing formats for the 18 ArenaX sports. */

export const SPORT_ICONS: Record<string, string> = {
  cricket: '🏏',
  badminton: '🏸',
  chess: '♟️',
  football: '⚽',
  basketball: '🏀',
  volleyball: '🏐',
  tennis: '🎾',
  'table-tennis': '🏓',
  carrom: '🔴',
  squash: '🥎',
  snooker: '🎱',
  kabaddi: '🤼',
  'kho-kho': '🏃',
  athletics: '🏃‍♂️',
  yoga: '🧘',
  swimming: '🏊',
  boxing: '🥊',
  archery: '🏹',
};

export function sportIcon(id: string | null | undefined): string {
  return (id && SPORT_ICONS[id]) || '🏅';
}

export const FORMATS_BY_SPORT: Record<string, string[]> = {
  cricket: ['Practice Match', 'Friendly Match', 'Competitive Match', 'T20', 'T10'],
  badminton: ["Men's Singles", "Women's Singles", "Men's Doubles", "Women's Doubles", 'Mixed Doubles'],
  chess: ['Rapid', 'Blitz', 'Classical'],
  football: ['5 vs 5', '7 vs 7', '11 vs 11'],
  basketball: ['3 vs 3', '5 vs 5'],
  volleyball: ['6 vs 6', '4 vs 4', 'Beach 2 vs 2'],
  tennis: ["Men's Singles", "Women's Singles", "Men's Doubles", "Women's Doubles", 'Mixed Doubles'],
  'table-tennis': ["Men's Singles", "Women's Singles", "Men's Doubles", "Women's Doubles", 'Mixed Doubles'],
  carrom: ['Singles', 'Doubles'],
  squash: ['Singles', 'Doubles'],
  snooker: ['Frame Match', 'Best of 3', 'Best of 5'],
  kabaddi: ['7 vs 7', '5 vs 5'],
  'kho-kho': ['9 vs 9', '7 vs 7', '6 vs 6'],
  athletics: ['100m', '200m', '400m', 'Relay', 'Long Jump'],
  yoga: ['Individual Session', 'Group Session'],
  swimming: ['Freestyle', 'Backstroke', 'Breaststroke', 'Butterfly', 'Relay'],
  boxing: ['Lightweight', 'Welterweight', 'Middleweight', 'Heavyweight'],
  archery: ['Recurve', 'Compound', 'Recurve Team', 'Compound Team'],
};

export function formatsFor(sportId: string | null | undefined): string[] {
  return (sportId && FORMATS_BY_SPORT[sportId]) || [];
}
