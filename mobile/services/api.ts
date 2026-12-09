import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import { supabase } from '@/services/supabase';
import type {
  AnalysePhotoAPIResponse,
  CollectionResponse,
  LiveGuidanceResponse,
  MatchedContact,
  PictureCard,
  PictureCardCreatePayload,
  RefinedPhotoResponse,
  SaveCardResponse,
  SharedCardItem,
} from '@/types/pictureCard';

const RAW_API_URL = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:8000';
export const API_BASE_URL = RAW_API_URL.replace(/\/+$/, '');

const DEVICE_ID_FILENAME = 'photon-device-id.txt';
let cachedUserId: string | null = null;

function generateUuidV4(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const rand = Math.floor(Math.random() * 16);
    const value = char === 'x' ? rand : (rand & 0x3) | 0x8;
    return value.toString(16);
  });
}

/**
 * Returns a persistent device-scoped UUID for MVP user tracking without auth.
 */
export async function getDeviceUserId(): Promise<string> {
  if (cachedUserId) {
    return cachedUserId;
  }

  if (Platform.OS === 'web') {
    try {
      const existing = window.localStorage.getItem(DEVICE_ID_FILENAME);
      if (existing && existing.trim()) {
        cachedUserId = existing.trim();
        return cachedUserId;
      }
      const created = generateUuidV4();
      window.localStorage.setItem(DEVICE_ID_FILENAME, created);
      cachedUserId = created;
      return created;
    } catch {
      cachedUserId = generateUuidV4();
      return cachedUserId;
    }
  }

  try {
    const idFile = new File(Paths.document, DEVICE_ID_FILENAME);
    if (idFile.exists) {
      const content = (await idFile.text()).trim();
      if (content) {
        cachedUserId = content;
        return cachedUserId;
      }
    }
    const created = generateUuidV4();
    idFile.create({ intermediates: true, overwrite: true });
    idFile.write(created);
    cachedUserId = created;
    return created;
  } catch {
    cachedUserId = generateUuidV4();
    return cachedUserId;
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${API_BASE_URL}${path}`;
  const isFormData =
    typeof FormData !== 'undefined' && init?.body instanceof FormData;

  const authHeaders: Record<string, string> = {};
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token) {
      authHeaders.Authorization = `Bearer ${session.access_token}`;
      authHeaders['X-User-Id'] = session.user.id;
    } else {
      authHeaders['X-User-Id'] = await getDeviceUserId();
    }
  } catch {
    authHeaders['X-User-Id'] = await getDeviceUserId();
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 45000);

  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      signal: init?.signal ?? controller.signal,
      headers: {
        Accept: 'application/json',
        ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
        ...authHeaders,
        ...(init?.headers ?? {}),
      },
    });
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    throw new Error(
      isAbort
        ? 'The PHOTON server is waking up (Render free-tier cold start). Please wait a few seconds and try again.'
        : `Unable to reach PHOTON server (${API_BASE_URL}). If hosted on Render free tier, it may be waking up—please retry in a few seconds.`,
    );
  } finally {
    clearTimeout(timeoutId);
  }

  if (!response.ok) {
    if (response.status === 503 || response.status === 504) {
      throw new Error(
        'The PHOTON server is waking up (Render cold start). Please retry in a few seconds.',
      );
    }
    let detail = `Request failed (${response.status})`;
    try {
      const errBody = await response.json();
      if (typeof errBody?.detail === 'string') {
        detail = errBody.detail;
      } else if (Array.isArray(errBody?.detail)) {
        detail = errBody.detail
          .map((item: { msg?: string; loc?: unknown[] }) =>
            item?.msg ? `${(item.loc ?? []).join('.')}: ${item.msg}` : JSON.stringify(item),
          )
          .join('; ');
      }
    } catch {
      // keep status message
    }
    throw new Error(detail);
  }

  return (await response.json()) as T;
}

export async function fetchCards(params?: {
  category?: string;
  featured?: boolean;
  limit?: number;
}): Promise<PictureCard[]> {
  const query = new URLSearchParams();
  if (params?.category && params.category !== 'All') {
    query.set('category', params.category);
  }
  if (params?.featured !== undefined) {
    query.set('featured', String(params.featured));
  }
  if (params?.limit !== undefined) {
    query.set('limit', String(params.limit));
  }
  const qs = query.toString();
  return apiFetch<PictureCard[]>(`/cards${qs ? `?${qs}` : ''}`);
}

export async function fetchCardById(cardId: string): Promise<PictureCard> {
  return apiFetch<PictureCard>(`/cards/${encodeURIComponent(cardId)}`);
}

async function localUriToBase64(uri: string): Promise<string | null> {
  if (!uri || uri.startsWith('http://') || uri.startsWith('https://')) {
    return null;
  }
  if (uri.startsWith('data:image/')) {
    return uri;
  }
  try {
    if (Platform.OS === 'web') {
      const blob = await (await fetch(uri)).blob();
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('Failed to read image blob'));
        reader.readAsDataURL(blob);
      });
    }
    const localFile = new File(uri);
    if (localFile.exists) {
      return await localFile.base64();
    }
  } catch {
    // fall back to passing URI
  }
  return null;
}

export async function createCard(payload: PictureCardCreatePayload): Promise<PictureCard> {
  let imageBase64 = payload.image_base64;
  let referenceImagePath = payload.reference_image_path;

  if (
    !imageBase64 &&
    referenceImagePath &&
    (referenceImagePath.startsWith('file://') ||
      referenceImagePath.startsWith('blob:') ||
      referenceImagePath.startsWith('data:'))
  ) {
    const converted = await localUriToBase64(referenceImagePath);
    if (converted) {
      imageBase64 = converted;
      if (referenceImagePath.startsWith('data:') || referenceImagePath.startsWith('blob:')) {
        referenceImagePath = undefined;
      }
    }
  }

  return apiFetch<PictureCard>('/cards', {
    method: 'POST',
    body: JSON.stringify({
      ...payload,
      reference_image_path: referenceImagePath,
      ...(imageBase64 ? { image_base64: imageBase64 } : {}),
    }),
  });
}

export async function discoverUsers(): Promise<MatchedContact[]> {
  return apiFetch<MatchedContact[]>('/users/discover');
}

export const createPictureCard = createCard;
export const getCollection = fetchCollection;
export const getReceivedCards = fetchReceivedCards;
export const saveCard = saveCardToCollection;
export const sendCardToContact = sendCardById;

export async function deleteCard(cardId: string): Promise<{ deleted: boolean; id: string }> {
  return apiFetch<{ deleted: boolean; id: string }>(
    `/cards/${encodeURIComponent(cardId)}`,
    { method: 'DELETE' },
  );
}

export async function sendCardToUser(params: {
  cardId: string;
  recipientId?: string;
  recipientEmail?: string;
  recipientPhone?: string;
  message?: string;
}): Promise<{ id: string; sender_id: string; recipient_id: string; card_id: string }> {
  return apiFetch('/cards/send', {
    method: 'POST',
    body: JSON.stringify({
      card_id: params.cardId,
      recipient_id: params.recipientId,
      recipient_email: params.recipientEmail,
      recipient_phone: params.recipientPhone,
      message: params.message,
    }),
  });
}

export async function saveCardToCollection(
  cardId: string,
): Promise<SaveCardResponse> {
  return apiFetch<SaveCardResponse>(`/cards/${encodeURIComponent(cardId)}/save`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function fetchCollection(): Promise<CollectionResponse> {
  return apiFetch<CollectionResponse>('/collection');
}

export async function fetchReceivedCards(): Promise<SharedCardItem[]> {
  return apiFetch<SharedCardItem[]>('/cards/received');
}

export async function matchContacts(
  emails: string[],
  phones: string[],
): Promise<MatchedContact[]> {
  return apiFetch<MatchedContact[]>('/contacts/match', {
    method: 'POST',
    body: JSON.stringify({ emails, phones }),
  });
}

export async function sendCardById(
  cardId: string,
  recipientId: string,
  message?: string,
): Promise<{ id: string; sender_id: string; recipient_id: string; card_id: string }> {
  return apiFetch(`/cards/${encodeURIComponent(cardId)}/send`, {
    method: 'POST',
    body: JSON.stringify({ recipient_id: recipientId, message }),
  });
}

export async function analysePhoto(
  imageUri: string,
  goal = 'recreate',
  userId?: string,
): Promise<AnalysePhotoAPIResponse> {
  const resolvedUserId = userId ?? (await getDeviceUserId());
  const formData = new FormData();

  if (Platform.OS === 'web') {
    const blob = await (await fetch(imageUri)).blob();
    formData.append('file', blob, 'photo.jpg');
  } else {
    formData.append('file', {
      uri: imageUri,
      name: 'photo.jpg',
      type: 'image/jpeg',
    } as unknown as Blob);
  }

  formData.append('goal', goal);
  formData.append('user_id', resolvedUserId);

  return apiFetch<AnalysePhotoAPIResponse>('/analyse-photo', {
    method: 'POST',
    body: formData,
  });
}

export async function refinePhoto(params: {
  sessionId?: string;
  context?: Record<string, unknown>;
  selectedStyle?: string;
  message: string;
}): Promise<{ session_id?: string | null; refinement: RefinedPhotoResponse }> {
  return apiFetch('/refine-photo', {
    method: 'POST',
    body: JSON.stringify({
      session_id: params.sessionId,
      context: params.context,
      selected_style: params.selectedStyle,
      message: params.message,
    }),
  });
}

export interface ReferenceCardPayload {
  title: string;
  reference_image_url?: string | null;
  pose_details?: string | null;
  lighting_details?: string | null;
  camera_settings?: string | null;
  ai_instructions?: string | null;
}

function summarizeRecord(value: unknown): string | undefined {
  if (!value) return undefined;
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(String).join(' • ');
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
      .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`);
    return entries.length > 0 ? entries.join('; ') : undefined;
  }
  return String(value);
}

export function buildReferenceCardPayload(card: PictureCard): ReferenceCardPayload {
  return {
    title: card.title,
    reference_image_url: card.reference_image_path,
    pose_details: summarizeRecord(card.pose_details),
    lighting_details: summarizeRecord(card.lighting_details),
    camera_settings: summarizeRecord(card.camera_settings),
    ai_instructions: summarizeRecord(card.ai_instructions),
  };
}

export async function guideLiveFrame(params: {
  frameBase64: string;
  cardId?: string;
  referenceCard?: ReferenceCardPayload;
  previousInstructions?: string[];
}): Promise<LiveGuidanceResponse> {
  return apiFetch<LiveGuidanceResponse>('/guide-live-frame', {
    method: 'POST',
    body: JSON.stringify({
      frame_base64: params.frameBase64,
      card_id: params.cardId,
      reference_card: params.referenceCard,
      previous_instructions: params.previousInstructions ?? [],
    }),
  });
}
