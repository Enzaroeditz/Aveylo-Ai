import type { AppCommand } from '../types/myra';

function extractAppName(text: string): string | null {
  const patterns = [
    /close (\w+)/,
    /(\w+) band karo/,
    /exit (\w+)/,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match && match[1]) {
      return match[1];
    }
  }
  return null;
}

export function parseCommand(text: string): AppCommand | null {
  const lower = text.toLowerCase().trim();
  if (!lower) return null;

  // Open app commands
  const openPatterns = [
    /open ([\w\s]+)/,
    /(\w+) kholo/,
    /(\w+) open karo/,
    /launch ([\w\s]+)/,
  ];
  for (const pattern of openPatterns) {
    const match = pattern.exec(lower);
    if (match && match[1]) {
      const appName = match[1].trim().split(/\s+/).slice(0, 2).join(' ');
      return { type: 'OPEN_APP', params: { app_name: appName } };
    }
  }

  // Close app commands
  if (lower.includes('close') || lower.includes('band karo') || lower.includes('exit')) {
    const appName = extractAppName(lower);
    return { type: 'CLOSE_APP', params: { app_name: appName ?? '' } };
  }

  // Prime contact commands (checked before generic call/message so "call my close friend" matches prime)
  if (
    lower.includes('close friend') ||
    lower.includes('prime contact') ||
    lower.includes('first contact')
  ) {
    if (lower.includes('call')) {
      return { type: 'PRIME_CALL', params: { index: '0' } };
    }
    if (lower.includes('message') || lower.includes('sms') || lower.includes('msg')) {
      return { type: 'PRIME_MSG', params: { index: '0' } };
    }
  }

  if (lower.includes('my love') || lower.includes('meri jaan') || lower.includes('jaan')) {
    if (lower.includes('call')) {
      return { type: 'PRIME_CALL', params: { index: '0' } };
    }
    if (lower.includes('message') || lower.includes('sms') || lower.includes('msg')) {
      return { type: 'PRIME_MSG', params: { index: '0' } };
    }
  }

  if (lower.includes('second contact')) {
    if (lower.includes('call')) {
      return { type: 'PRIME_CALL', params: { index: '1' } };
    }
    if (lower.includes('message') || lower.includes('sms')) {
      return { type: 'PRIME_MSG', params: { index: '1' } };
    }
  }

  // Call commands
  const callPatterns = [
    /call ([\w\s]+)/,
    /([\w\s]+) ko call karo/,
    /phone karo ([\w\s]+)/,
    /dial ([\w\s]+)/,
  ];
  for (const pattern of callPatterns) {
    const match = pattern.exec(lower);
    if (match && match[1]) {
      return { type: 'CALL', params: { name: match[1].trim(), number: '' } };
    }
  }

  // SMS commands
  const smsPatterns = [
    /send sms to ([\w\s]+)/,
    /sms bhejo ([\w\s]+) ko/,
    /message ([\w\s]+)/,
    /text ([\w\s]+)/,
  ];
  for (const pattern of smsPatterns) {
    const match = pattern.exec(lower);
    if (match && match[1]) {
      return { type: 'SMS', params: { name: match[1].trim(), message: '' } };
    }
  }

  // WhatsApp commands
  const whatsAppPatterns = [
    /whatsapp ([\w\s]+)/,
    /whatsapp karo ([\w\s]+)/,
    /wa msg ([\w\s]+)/,
  ];
  for (const pattern of whatsAppPatterns) {
    const match = pattern.exec(lower);
    if (match && match[1]) {
      return { type: 'WHATSAPP_MSG', params: { name: match[1].trim(), message: '' } };
    }
  }

  // Volume commands
  if (
    lower.includes('volume up') ||
    lower.includes('volume badhao') ||
    lower.includes('sound badhao')
  ) {
    return { type: 'VOLUME_UP', params: {} };
  }
  if (
    lower.includes('volume down') ||
    lower.includes('volume kam') ||
    lower.includes('sound kam')
  ) {
    return { type: 'VOLUME_DOWN', params: {} };
  }

  // Flashlight commands
  if (
    lower.includes('torch on') ||
    lower.includes('flashlight on') ||
    lower.includes('torch on karo')
  ) {
    return { type: 'FLASHLIGHT_ON', params: {} };
  }
  if (
    lower.includes('torch off') ||
    lower.includes('flashlight off') ||
    lower.includes('torch band')
  ) {
    return { type: 'FLASHLIGHT_OFF', params: {} };
  }

  // WiFi commands
  if (
    lower.includes('wifi on') ||
    lower.includes('wi-fi on') ||
    lower.includes('wifi on karo')
  ) {
    return { type: 'WIFI_ON', params: {} };
  }
  if (
    lower.includes('wifi off') ||
    lower.includes('wi-fi off') ||
    lower.includes('wifi band')
  ) {
    return { type: 'WIFI_OFF', params: {} };
  }

  // Bluetooth commands
  if (lower.includes('bluetooth on') || lower.includes('bluetooth on karo')) {
    return { type: 'BLUETOOTH_ON', params: {} };
  }
  if (lower.includes('bluetooth off') || lower.includes('bluetooth band')) {
    return { type: 'BLUETOOTH_OFF', params: {} };
  }

  return null;
}
