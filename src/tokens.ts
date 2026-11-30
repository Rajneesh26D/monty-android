export const surfaces = ['amoled', 'obsidian', 'light'] as const;
export type Surface = (typeof surfaces)[number];

export const accents = ['blue', 'ruby', 'violet', 'teal', 'amber', 'rose'] as const;
export type Accent = (typeof accents)[number];

export interface SurfaceTokens {
  mode: 'dark' | 'light';
  bg: string;
  surface1: string;
  surface2: string;
  text: string;
  textMuted: string;
  line: string;
  choiceSelected: string;
  onChoiceSelected: string;
}

export interface AccentTokens {
  accent: string;
  accentSolid: string;
  accentHover: string;
  onAccent: string;
  accentSoft: Record<Surface, string>;
  accentRing: string;
}

export const surfaceTokens: Record<Surface, SurfaceTokens> = {
  amoled: {
    mode: 'dark',
    bg: '#000000',
    surface1: '#0E0E11',
    surface2: '#17171B',
    text: '#ECECF1',
    textMuted: '#A6A6B3',
    line: '#272730',
    choiceSelected: '#A8C7FF',
    onChoiceSelected: '#12264A',
  },
  obsidian: {
    mode: 'dark',
    bg: '#0B0D14',
    surface1: '#131722',
    surface2: '#1C2233',
    text: '#E8EAF2',
    textMuted: '#A3A9BC',
    line: '#2B334D',
    choiceSelected: '#A8C7FF',
    onChoiceSelected: '#12264A',
  },
  light: {
    mode: 'light',
    bg: '#FAFAFC',
    surface1: '#FFFFFF',
    surface2: '#F1F2F7',
    text: '#14161F',
    textMuted: '#4A4F62',
    line: '#D2D6E4',
    choiceSelected: '#2456BA',
    onChoiceSelected: '#FFFFFF',
  },
};

export const darkAccentTokens: Record<Accent, Omit<AccentTokens, 'accentSoft'> & { accentSoft: Record<'amoled' | 'obsidian', string> }> = {
  blue: {
    accent: '#8AB4FF',
    accentSolid: '#3B6FE0',
    accentHover: '#2E5CC7',
    onAccent: '#FFFFFF',
    accentRing: 'rgba(138, 180, 255, 0.28)',
    accentSoft: { amoled: '#222837', obsidian: '#263045' },
  },
  ruby: {
    accent: '#FF7A8A',
    accentSolid: '#D63049',
    accentHover: '#BC233A',
    onAccent: '#FFFFFF',
    accentRing: 'rgba(255, 122, 138, 0.28)',
    accentSoft: { amoled: '#351F24', obsidian: '#392733' },
  },
  violet: {
    accent: '#B79CFF',
    accentSolid: '#7A55E0',
    accentHover: '#6743CE',
    onAccent: '#FFFFFF',
    accentRing: 'rgba(183, 156, 255, 0.28)',
    accentSoft: { amoled: '#292537', obsidian: '#2E2C45' },
  },
  teal: {
    accent: '#3DD6C0',
    accentSolid: '#2CC4AE',
    accentHover: '#43D4BF',
    onAccent: '#00201B',
    accentRing: 'rgba(61, 214, 192, 0.28)',
    accentSoft: { amoled: '#152E2D', obsidian: '#1A353B' },
  },
  amber: {
    accent: '#FFC857',
    accentSolid: '#FFB300',
    accentHover: '#FFC12E',
    onAccent: '#1A1200',
    accentRing: 'rgba(255, 200, 87, 0.28)',
    accentSoft: { amoled: '#342C1C', obsidian: '#39332B' },
  },
  rose: {
    accent: '#FF8FB8',
    accentSolid: '#C93A74',
    accentHover: '#B12C62',
    onAccent: '#FFFFFF',
    accentRing: 'rgba(255, 143, 184, 0.28)',
    accentSoft: { amoled: '#35222C', obsidian: '#392A3A' },
  },
};

export const lightAccentTokens: Record<Accent, { accent: string; accentSolid: string; accentHover: string; onAccent: string; accentSoft: string; accentRing: string }> = {
  blue: {
    accent: '#2556C8',
    accentSolid: '#2556C8',
    accentHover: '#1D47AA',
    onAccent: '#FFFFFF',
    accentSoft: '#E9EEFA',
    accentRing: 'rgba(37, 86, 200, 0.24)',
  },
  ruby: {
    accent: '#C2182F',
    accentSolid: '#C2182F',
    accentHover: '#A41226',
    onAccent: '#FFFFFF',
    accentSoft: '#F9E8EA',
    accentRing: 'rgba(194, 24, 47, 0.24)',
  },
  violet: {
    accent: '#6A41D1',
    accentSolid: '#6A41D1',
    accentHover: '#5832B6',
    onAccent: '#FFFFFF',
    accentSoft: '#F0ECFA',
    accentRing: 'rgba(106, 65, 209, 0.24)',
  },
  teal: {
    accent: '#0A7366',
    accentSolid: '#0A7366',
    accentHover: '#085E53',
    onAccent: '#FFFFFF',
    accentSoft: '#E6F1F0',
    accentRing: 'rgba(10, 115, 102, 0.24)',
  },
  amber: {
    accent: '#8F5F00',
    accentSolid: '#8F5F00',
    accentHover: '#774E00',
    onAccent: '#FFFFFF',
    accentSoft: '#F4EFE6',
    accentRing: 'rgba(143, 95, 0, 0.24)',
  },
  rose: {
    accent: '#B8316A',
    accentSolid: '#B8316A',
    accentHover: '#9C2658',
    onAccent: '#FFFFFF',
    accentSoft: '#F8EAF0',
    accentRing: 'rgba(184, 49, 106, 0.24)',
  },
};
