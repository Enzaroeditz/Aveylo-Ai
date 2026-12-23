/**
 * Centralized public branding and private developer profile configuration for Aveylo.
 * Keeps public branding separate from private contact metadata (email is gated
 * by a visibility toggle and never disclosed in ordinary AI chat turns).
 */

export const PUBLIC_BRANDING = {
  appName: 'Aveylo',
  displayName: 'AVEYLO',
  assistantName: 'Aveylo',
  voiceAssistantName: 'Aveylo',
  subtitle: 'PERSONAL AI ASSISTANT',
  pronunciation: 'A-vey-lo (अवेयलो)',
  brandName: 'Aveylo Tech Co.',
  developerHandle: 'Aveylo',
  developerSignature: 'Aveylo',
  customizationCredit: 'Developed by Surya Biswas · Aveylo Tech Co.',
  alternativeName: 'Zavirox',
  packageId: 'com.aveylo.assistant',
  wakeWordPrimary: 'Hey Aveylo',
  wakeWordSecondary: ['Aveylo', 'Hello Aveylo', 'Okay Aveylo'],
  version: '2.0.0',
  sourceRepository: 'https://github.com/Enzaroeditz/aveylo-ai-',
  defaultLanguage: 'Hinglish',
  startupTagline: 'PRESENTS',
} as const;

export interface CreatorPrivateProfile {
  realName: string;
  creatorHandle: string;
  alternativeName: string;
  developerBrand: string;
  developerSignature: string;
  developerEmail: string;
  preferredLanguage: string;
  showContactEmail: boolean;
  repositoryUrl: string;
}

export const DEFAULT_CREATOR_PROFILE: CreatorPrivateProfile = {
  realName: 'Surya Biswas',
  creatorHandle: 'Aveylo',
  alternativeName: 'Zavirox',
  developerBrand: 'Aveylo Tech Co.',
  developerSignature: 'Aveylo',
  developerEmail: 'aveylo.x@gmail.com',
  preferredLanguage: 'Hinglish',
  showContactEmail: false,
  repositoryUrl: 'https://github.com/Enzaroeditz/aveylo-ai-',
};

export const CREATOR_PROFILE_STORAGE_KEY = 'isha_creator_profile_v2';

export function loadCreatorProfile(): CreatorPrivateProfile {
  try {
    const raw = window.localStorage.getItem(CREATOR_PROFILE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CREATOR_PROFILE };
    const parsed = JSON.parse(raw) as Partial<CreatorPrivateProfile>;
    return {
      ...DEFAULT_CREATOR_PROFILE,
      realName:
        typeof parsed.realName === 'string' && parsed.realName.trim()
          ? parsed.realName.trim().slice(0, 80)
          : DEFAULT_CREATOR_PROFILE.realName,
      creatorHandle:
        typeof parsed.creatorHandle === 'string' && parsed.creatorHandle.trim()
          ? parsed.creatorHandle.trim().slice(0, 48)
          : DEFAULT_CREATOR_PROFILE.creatorHandle,
      alternativeName:
        typeof parsed.alternativeName === 'string' && parsed.alternativeName.trim()
          ? parsed.alternativeName.trim().slice(0, 48)
          : DEFAULT_CREATOR_PROFILE.alternativeName,
      developerBrand:
        typeof parsed.developerBrand === 'string' && parsed.developerBrand.trim()
          ? parsed.developerBrand.trim().slice(0, 80)
          : DEFAULT_CREATOR_PROFILE.developerBrand,
      developerSignature:
        typeof parsed.developerSignature === 'string' && parsed.developerSignature.trim()
          ? parsed.developerSignature.trim().slice(0, 48)
          : DEFAULT_CREATOR_PROFILE.developerSignature,
      developerEmail:
        typeof parsed.developerEmail === 'string' && parsed.developerEmail.trim()
          ? parsed.developerEmail.trim().slice(0, 120)
          : DEFAULT_CREATOR_PROFILE.developerEmail,
      preferredLanguage:
        typeof parsed.preferredLanguage === 'string' && parsed.preferredLanguage.trim()
          ? parsed.preferredLanguage.trim().slice(0, 32)
          : DEFAULT_CREATOR_PROFILE.preferredLanguage,
      showContactEmail: Boolean(parsed.showContactEmail),
      repositoryUrl: DEFAULT_CREATOR_PROFILE.repositoryUrl,
    };
  } catch {
    return { ...DEFAULT_CREATOR_PROFILE };
  }
}

export function saveCreatorProfile(profile: CreatorPrivateProfile): void {
  try {
    window.localStorage.setItem(CREATOR_PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage quota errors
  }
}

export const THIRD_PARTY_CREDITS = [
  {
    name: 'OpenJarvis / OpenUltron HUD',
    license: 'Apache License 2.0',
    attribution: 'Copyright 2025 The OpenJarvis Authors. Reference HUD styling, NeuralOrb WebGL2 core, orb state table, and 2D neuralSphere fallback.',
  },
  {
    name: 'Infinite, 3D Head Scan (optional mesh reference)',
    license: 'CC BY 3.0',
    attribution: 'Lee Perry-Smith (triplegangers.com / ir-ltd.net). Sentinel runs 100% offline with its procedural humanoid bust.',
  },
  {
    name: 'Les Coteaux de la Dordogne',
    license: 'Free for personal use (BlackFridayFont FMF)',
    attribution: 'Thomas Boucherie — FMF (https://blackfridayfont.com). Commercial use requires a separate license (€2 per font, per project).',
  },
  {
    name: 'UT Breado Sans Demo & UT Breado Script Demo',
    license: 'Demo font license',
    attribution: 'Included locally from the supplied Aveylo font bundle. Confirm commercial distribution rights before publishing a commercial release.',
  },
] as const;
