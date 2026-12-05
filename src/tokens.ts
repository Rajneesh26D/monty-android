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

/* --------------------------------------------------------------------------
   Named theme presets
   -------------------------------------------------------------------------- */
export interface ThemePaletteTokens {
  bg: string;
  surface1: string;
  surface2: string;
  text: string;
  textMuted: string;
  line: string;
  choiceSelected: string;
  onChoiceSelected: string;
  accent: string;
  accentSolid: string;
  accentHover: string;
  onAccent: string;
  accentSoft: string;
  accentRing: string;
}

export interface ThemePreset {
  id: string;
  name: string;
  description: string;
  mode: 'dark' | 'light';
  /** Legacy axes kept in sync so older CSS and stored settings stay coherent. */
  surface: Surface;
  accent: Accent;
  swatches: [string, string, string];
  tokens: ThemePaletteTokens;
}

export const themePresets: ThemePreset[] = [
  {
    id: 'default',
    name: 'Default',
    description: 'AMOLED black with a calm blue accent.',
    mode: 'dark',
    surface: 'amoled',
    accent: 'blue',
    swatches: ['#000000', '#222837', '#8AB4FF'],
    tokens: {
      bg: '#000000', surface1: '#0E0E11', surface2: '#17171B',
      text: '#ECECF1', textMuted: '#A6A6B3', line: '#272730',
      choiceSelected: '#A8C7FF', onChoiceSelected: '#12264A',
      accent: '#8AB4FF', accentSolid: '#3B6FE0', accentHover: '#2E5CC7',
      onAccent: '#FFFFFF', accentSoft: '#222837', accentRing: 'rgba(138, 180, 255, 0.28)',
    },
  },
  {
    id: 'dynamic',
    name: 'Dynamic',
    description: 'Deep indigo with a vivid violet glow.',
    mode: 'dark',
    surface: 'obsidian',
    accent: 'violet',
    swatches: ['#0B0B14', '#262046', '#9D8CFF'],
    tokens: {
      bg: '#0B0B14', surface1: '#141426', surface2: '#1D1D38',
      text: '#ECEBFF', textMuted: '#A8A5C8', line: '#2E2C4F',
      choiceSelected: '#C9BEFF', onChoiceSelected: '#1B1040',
      accent: '#9D8CFF', accentSolid: '#6C4CE0', accentHover: '#5A3BCB',
      onAccent: '#FFFFFF', accentSoft: '#262046', accentRing: 'rgba(157, 140, 255, 0.30)',
    },
  },
  {
    id: 'catppuccin',
    name: 'Catppuccin',
    description: 'Soft mocha mauves and pastel lavender.',
    mode: 'dark',
    surface: 'obsidian',
    accent: 'violet',
    swatches: ['#1E1E2E', '#313244', '#CBA6F7'],
    tokens: {
      bg: '#1E1E2E', surface1: '#252538', surface2: '#313244',
      text: '#CDD6F4', textMuted: '#A6ADC8', line: '#45475A',
      choiceSelected: '#F5C2E7', onChoiceSelected: '#30202E',
      accent: '#CBA6F7', accentSolid: '#8839EF', accentHover: '#772BD6',
      onAccent: '#FFFFFF', accentSoft: '#3A2E4D', accentRing: 'rgba(203, 166, 247, 0.30)',
    },
  },
  {
    id: 'aurora',
    name: 'Aurora',
    description: 'Northern teal with a mint-green light.',
    mode: 'dark',
    surface: 'obsidian',
    accent: 'teal',
    swatches: ['#071A20', '#123445', '#5EF2C2'],
    tokens: {
      bg: '#071A20', surface1: '#0C2430', surface2: '#123445',
      text: '#E3F7F4', textMuted: '#9FC7C4', line: '#1E4753',
      choiceSelected: '#B8FFE9', onChoiceSelected: '#05332A',
      accent: '#5EF2C2', accentSolid: '#12B98E', accentHover: '#0FA57E',
      onAccent: '#04231B', accentSoft: '#123B36', accentRing: 'rgba(94, 242, 194, 0.28)',
    },
  },
  {
    id: 'cotton-candy',
    name: 'Cotton Candy',
    description: 'Plum shadows with a sweet pink accent.',
    mode: 'dark',
    surface: 'obsidian',
    accent: 'rose',
    swatches: ['#1A1018', '#3A1F35', '#FF9BD2'],
    tokens: {
      bg: '#1A1018', surface1: '#241624', surface2: '#332033',
      text: '#FFEAF7', textMuted: '#D3A8C9', line: '#4A2C45',
      choiceSelected: '#FFD1E9', onChoiceSelected: '#3A0A26',
      accent: '#FF9BD2', accentSolid: '#D64FA0', accentHover: '#BE3F8D',
      onAccent: '#2A0018', accentSoft: '#3A1F35', accentRing: 'rgba(255, 155, 210, 0.28)',
    },
  },
  {
    id: 'doom',
    name: 'Doom',
    description: 'Ember orange on charcoal black.',
    mode: 'dark',
    surface: 'amoled',
    accent: 'amber',
    swatches: ['#0A0503', '#34150D', '#FF6B3D'],
    tokens: {
      bg: '#0A0503', surface1: '#140B08', surface2: '#21120D',
      text: '#F4E3D7', textMuted: '#C2A08F', line: '#3A2118',
      choiceSelected: '#FFC4A8', onChoiceSelected: '#3A1405',
      accent: '#FF6B3D', accentSolid: '#C23B14', accentHover: '#A83210',
      onAccent: '#FFF3EC', accentSoft: '#34150D', accentRing: 'rgba(255, 107, 61, 0.30)',
    },
  },
  {
    id: 'green-apple',
    name: 'Green Apple',
    description: 'Fresh lime green on deep woodland.',
    mode: 'dark',
    surface: 'obsidian',
    accent: 'teal',
    swatches: ['#06120A', '#133A1E', '#7CF08A'],
    tokens: {
      bg: '#06120A', surface1: '#0C1C11', surface2: '#13291A',
      text: '#E4F7E8', textMuted: '#9EC3A6', line: '#21452B',
      choiceSelected: '#BDFFC6', onChoiceSelected: '#06330F',
      accent: '#7CF08A', accentSolid: '#22B84A', accentHover: '#1BA13F',
      onAccent: '#00220C', accentSoft: '#133A1E', accentRing: 'rgba(124, 240, 138, 0.28)',
    },
  },
  {
    id: 'gruvbox',
    name: 'Gruvbox',
    description: 'Warm retro beige and amber.',
    mode: 'dark',
    surface: 'obsidian',
    accent: 'amber',
    swatches: ['#1D2021', '#3A3320', '#FABD2F'],
    tokens: {
      bg: '#1D2021', surface1: '#282828', surface2: '#32302F',
      text: '#EBDBB2', textMuted: '#BDAE93', line: '#504945',
      choiceSelected: '#FFE2A1', onChoiceSelected: '#3A2A00',
      accent: '#FABD2F', accentSolid: '#D79921', accentHover: '#BF8717',
      onAccent: '#2A1D00', accentSoft: '#3A3320', accentRing: 'rgba(250, 189, 47, 0.28)',
    },
  },
  {
    id: 'sunset',
    name: 'Sunset',
    description: 'Burnt maroon fading into warm orange.',
    mode: 'dark',
    surface: 'obsidian',
    accent: 'amber',
    swatches: ['#1A0C10', '#3A1E18', '#FFA25C'],
    tokens: {
      bg: '#1A0C10', surface1: '#241216', surface2: '#331A1E',
      text: '#FFE8DF', textMuted: '#D3AAA0', line: '#4A262A',
      choiceSelected: '#FFD0B0', onChoiceSelected: '#3A1600',
      accent: '#FFA25C', accentSolid: '#E0662E', accentHover: '#C85724',
      onAccent: '#2A0D00', accentSoft: '#3A1E18', accentRing: 'rgba(255, 162, 92, 0.28)',
    },
  },
  {
    id: 'ocean',
    name: 'Ocean',
    description: 'Midnight navy with a clear sky blue.',
    mode: 'dark',
    surface: 'obsidian',
    accent: 'blue',
    swatches: ['#04121E', '#0E3149', '#5CC8FF'],
    tokens: {
      bg: '#04121E', surface1: '#0A2032', surface2: '#102C42',
      text: '#E1F1FF', textMuted: '#9DBBD3', line: '#1B3C56',
      choiceSelected: '#B8E7FF', onChoiceSelected: '#002B45',
      accent: '#5CC8FF', accentSolid: '#1687C9', accentHover: '#1275B1',
      onAccent: '#001A2A', accentSoft: '#0E3149', accentRing: 'rgba(92, 200, 255, 0.28)',
    },
  },
  {
    id: 'forest',
    name: 'Forest',
    description: 'Mossy greens and soft leaf light.',
    mode: 'dark',
    surface: 'obsidian',
    accent: 'teal',
    swatches: ['#07130E', '#153A24', '#8FE3A0'],
    tokens: {
      bg: '#07130E', surface1: '#0D2117', surface2: '#143020',
      text: '#E5F3E9', textMuted: '#A3C2AC', line: '#234A33',
      choiceSelected: '#C6F5D2', onChoiceSelected: '#032712',
      accent: '#8FE3A0', accentSolid: '#2E9E54', accentHover: '#268A48',
      onAccent: '#00220F', accentSoft: '#153A24', accentRing: 'rgba(143, 227, 160, 0.28)',
    },
  },
  {
    id: 'rose',
    name: 'Rose',
    description: 'Dark wine with a bright rose accent.',
    mode: 'dark',
    surface: 'obsidian',
    accent: 'rose',
    swatches: ['#180A10', '#3D1B29', '#FF9CB8'],
    tokens: {
      bg: '#180A10', surface1: '#241018', surface2: '#341923',
      text: '#FFE9F0', textMuted: '#D6A6B7', line: '#4D2635',
      choiceSelected: '#FFCDDC', onChoiceSelected: '#3A0018',
      accent: '#FF9CB8', accentSolid: '#D64C7A', accentHover: '#BE3D69',
      onAccent: '#2A0012', accentSoft: '#3D1B29', accentRing: 'rgba(255, 156, 184, 0.28)',
    },
  },
];

export type ThemePresetId = (typeof themePresets)[number]['id'];

export const defaultThemePresetId: ThemePresetId = 'default';

export function themePreset(id: string | undefined): ThemePreset | undefined {
  return themePresets.find((preset) => preset.id === id);
}

export const themeVarMap: Record<keyof ThemePaletteTokens, string> = {
  bg: '--bg',
  surface1: '--surface-1',
  surface2: '--surface-2',
  text: '--text',
  textMuted: '--text-muted',
  line: '--line',
  choiceSelected: '--choice-selected',
  onChoiceSelected: '--on-choice-selected',
  accent: '--accent',
  accentSolid: '--accent-solid',
  accentHover: '--accent-hover',
  onAccent: '--on-accent',
  accentSoft: '--accent-soft',
  accentRing: '--accent-ring',
};
