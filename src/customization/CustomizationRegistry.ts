import type { AccentTone, PreferredLanguage, VoiceName } from '../types/moshi';
import type { AppInterfaceMode, HologramRendererId } from '../utils/hologramSettings';
import type { FontOptionId, FontSlotId } from '../utils/typographySettings';

export interface ThemeAliasEntry {
  id: AccentTone;
  displayName: string;
  aliases: string[];
}

export interface ModeAliasEntry {
  id: AppInterfaceMode;
  displayName: string;
  aliases: string[];
}

export interface HologramAliasEntry {
  id: HologramRendererId;
  displayName: string;
  aliases: string[];
}

export interface FontAliasEntry {
  id: FontOptionId;
  displayName: string;
  aliases: string[];
}

export interface VoiceAliasEntry {
  id: VoiceName;
  displayName: string;
  aliases: string[];
}

export const THEME_REGISTRY: ThemeAliasEntry[] = [
  {
    id: 'sakura',
    displayName: 'Sakura Petals',
    aliases: ['sakura', 'sakura petals', 'pink', 'petal', 'petals', 'cherry blossom', 'blossom', 'rose', 'gulabi', 'পিঙ্ক', 'गुलाबी'],
  },
  {
    id: 'botanical',
    displayName: 'Emerald Leaf',
    aliases: ['botanical', 'emerald', 'emerald leaf', 'green', 'leaf', 'leaves', 'forest', 'jade', 'nature', 'hara', 'हरा'],
  },
  {
    id: 'diner',
    displayName: 'Golden Feast',
    aliases: ['diner', 'golden feast', 'yellow', 'burger', 'pizza', 'fast food', 'food', 'golden', 'amber', 'peela', 'पीला'],
  },
  {
    id: 'ultron',
    displayName: 'Ultron Prime',
    aliases: ['ultron prime', 'gunmetal', 'iron prime', 'ultron prime theme'],
  },
  {
    id: 'blood',
    displayName: 'Dark Scarlet',
    aliases: ['dark scarlet', 'blood', 'maroon', 'burgundy', 'dark red', 'darker red'],
  },
  {
    id: 'crimson',
    displayName: 'Crimson Core',
    aliases: ['crimson core', 'crimson', 'red', 'scarlet', 'laal', 'lal', 'लाल'],
  },
  {
    id: 'solar',
    displayName: 'Solar Ember',
    aliases: ['solar ember', 'solar', 'orange', 'ember', 'sunset', 'fire', 'narangi', 'नारंगी'],
  },
  {
    id: 'ghost',
    displayName: 'Titanium Mono',
    aliases: ['titanium mono', 'ghost', 'mono', 'monochrome', 'silver', 'white', 'titanium', 'grey', 'gray', 'minimal'],
  },
];

export const MODE_REGISTRY: ModeAliasEntry[] = [
  {
    id: 'classic',
    displayName: 'Aveylo Classic',
    aliases: ['classic mode', 'classic ui', 'aveylo classic', 'normal mode', 'default ui', 'moshi mode', 'exit beast mode', 'beast mode band', 'beast mode off'],
  },
  {
    id: 'sentinel',
    displayName: 'Aveylo Sentinel',
    aliases: ['sentinel mode', 'aveylo sentinel', 'sentinel interface', 'sentinel view'],
  },
  {
    id: 'beast',
    displayName: 'Aveylo — Ultron Beast Mode',
    aliases: ['beast mode', 'ultron beast mode', 'ultron beast', 'openultron mode', 'beast interface'],
  },
];

export const HOLOGRAM_REGISTRY: HologramAliasEntry[] = [
  {
    id: 'sentinel_humanoid',
    displayName: 'Sentinel Humanoid',
    aliases: ['sentinel humanoid', 'humanoid hologram', 'sentinel hologram', 'humanoid', 'hologram bust', 'sentinel bust'],
  },
  {
    id: 'openultron_orb',
    displayName: 'OpenUltron Neural Orb',
    aliases: ['openultron orb', 'neural orb', 'openultron neural orb', 'neural cloud', 'particle orb', 'orb hologram'],
  },
  {
    id: 'ultron_reactor_v2',
    displayName: 'Ultron Reactor v2',
    aliases: ['ultron reactor v2', 'reactor v2', 'globe reactor', 'hologram globe'],
  },
  {
    id: 'moshi_reactor',
    displayName: 'Original Moshi Reactor',
    aliases: ['moshi reactor', 'original reactor', 'original moshi reactor', 'classic reactor', 'glass orb'],
  },
];

export const FONT_REGISTRY: FontAliasEntry[] = [
  {
    id: 'ut_breado_script',
    displayName: 'UT Breado Script',
    aliases: ['ut breado script', 'breado script', 'script font', 'signature font'],
  },
  {
    id: 'ut_breado_sans',
    displayName: 'UT Breado Sans',
    aliases: ['ut breado sans', 'breado sans', 'breado font'],
  },
  {
    id: 'les_coteaux',
    displayName: 'Les Coteaux de la Dordogne',
    aliases: ['les coteaux', 'coteaux', 'dordogne', 'editorial font', 'serif font'],
  },
  {
    id: 'original_moshi',
    displayName: 'Original Moshi Font',
    aliases: ['original moshi font', 'moshi font', 'original font'],
  },
  {
    id: 'system_default',
    displayName: 'System Default Font',
    aliases: ['system default font', 'system font', 'default font', 'normal font'],
  },
  {
    id: 'openultron_hud',
    displayName: 'OpenUltron Display / HUD',
    aliases: ['openultron hud', 'hud font', 'ultron font', 'mono font', 'tech font'],
  },
];

export const VOICE_REGISTRY: VoiceAliasEntry[] = [
  { id: 'Leda', displayName: 'Aveylo Leda', aliases: ['leda', 'aveylo leda'] },
  { id: 'Kore', displayName: 'Aveylo Kore', aliases: ['kore', 'aveylo kore'] },
  { id: 'Achernar', displayName: 'Aveylo Achernar', aliases: ['achernar', 'aveylo achernar'] },
];

export const LANGUAGE_REGISTRY: Array<{ id: PreferredLanguage; displayName: string; aliases: string[] }> = [
  { id: 'hinglish', displayName: 'Hinglish', aliases: ['hinglish'] },
  { id: 'hi', displayName: 'Hindi', aliases: ['hindi', 'हिंदी', 'हिन्दी'] },
  { id: 'en', displayName: 'English', aliases: ['english', 'angrezi'] },
  { id: 'bn', displayName: 'Bengali', aliases: ['bengali', 'bangla', 'বাংলা'] },
];

export const FONT_SLOT_KEYWORDS: Array<{ slot: FontSlotId; keywords: string[] }> = [
  { slot: 'heading', keywords: ['heading', 'headings', 'title', 'titles', 'header'] },
  { slot: 'body', keywords: ['body', 'paragraph', 'text'] },
  { slot: 'chat', keywords: ['chat', 'message', 'messages'] },
  { slot: 'button', keywords: ['button', 'buttons', 'nav', 'dock'] },
  { slot: 'brand', keywords: ['brand', 'logo', 'wordmark'] },
  { slot: 'signature', keywords: ['signature', 'dev signature'] },
  { slot: 'hud', keywords: ['hud', 'status', 'telemetry', 'counter'] },
  { slot: 'primary', keywords: ['primary', 'global', 'all', 'app'] },
];
