import idleImg from './images/moshi_idle_1796469318598.jpg';
import listeningImg from './images/moshi_listening_1796469319259.jpg';
import thinkingImg from './images/moshi_thinking_1796469319681.jpg';
import speakingImg from './images/moshi_speaking_1796469320389.jpg';
import sleepingImg from './images/moshi_sleeping_1796469320941.jpg';
import fullCasualImg from './images/moshi_full_casual_1796469662035.jpg';
import fullCozyImg from './images/moshi_full_cozy_1796469663154.jpg';
import fullCyberImg from './images/moshi_full_cyber_1796469662365.jpg';
import fullEveningImg from './images/moshi_full_evening_1796469662620.jpg';
import type { CharacterState, OutfitId } from '../types/moshi';

export const MOSHI_CHARACTER_ASSETS: Record<CharacterState, string> = {
  IDLE: idleImg,
  LISTENING: listeningImg,
  THINKING: thinkingImg,
  SPEAKING: speakingImg,
  SLEEPING: sleepingImg,
  OFFLINE: idleImg,
};

export const MOSHI_FULLBODY_OUTFITS: Record<OutfitId, string> = {
  casual: fullCasualImg,
  cozy: fullCozyImg,
  cyber: fullCyberImg,
  evening: fullEveningImg,
};

export const MOSHI_BLINK_FRAME = sleepingImg;
export const MOSHI_SPEAK_CLOSED_FRAME = idleImg;
export const MOSHI_SPEAK_OPEN_FRAME = speakingImg;

export const ALL_CHARACTER_IMAGE_URLS = [
  idleImg,
  listeningImg,
  thinkingImg,
  speakingImg,
  sleepingImg,
];

export const ALL_FULLBODY_IMAGE_URLS = [
  fullCasualImg,
  fullCozyImg,
  fullCyberImg,
  fullEveningImg,
];
