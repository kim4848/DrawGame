import type {
  CreateRoomResponse,
  JoinRoomResponse,
  PollResponse,
  RoomStateResponse,
  RevealResponse,
  GalleryDrawing,
  WordPack,
  PublicRoomDto,
} from './types';
import { ApiError, fetchWithTimeout, retryWithBackoff } from './utils/network';

export { ApiError };

const BASE = '';

// A drawing can take a while to send on a slow connection
const UPLOAD_TIMEOUT_MS = 30000;

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(body.error || `HTTP ${res.status}`, res.status);
  }
  return res.json();
}

export async function createRoom(
  name: string,
  isPublic: boolean = false,
  minPlayers: number = 3,
  maxPlayers: number = 12
): Promise<CreateRoomResponse> {
  const res = await fetchWithTimeout(`${BASE}/api/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, isPublic, minPlayers, maxPlayers }),
  });
  return json(res);
}

/** With a playerId (32 random hex digits), the same join can be sent again without joining twice. */
export async function joinRoom(code: string, name: string, playerId?: string): Promise<JoinRoomResponse> {
  const res = await fetchWithTimeout(`${BASE}/api/rooms/${code}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, playerId }),
  });
  return json(res);
}

export async function rejoinRoom(code: string, playerId: string): Promise<{ roomId: string; status: string }> {
  const res = await fetchWithTimeout(`${BASE}/api/rooms/${code}/rejoin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId }),
  });
  return json(res);
}

export async function getRoomState(code: string): Promise<RoomStateResponse> {
  const res = await fetchWithTimeout(`${BASE}/api/rooms/${code}`);
  return json(res);
}

export async function removePlayer(roomId: string, hostId: string, playerId: string): Promise<void> {
  const res = await fetchWithTimeout(`${BASE}/api/rooms/${roomId}/remove-player`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hostId, playerId }),
  });
  await json(res);
}

export async function startGame(
  roomId: string,
  playerId: string,
  drawTimer?: number,
  guessTimer?: number,
  wordPackId?: string
): Promise<void> {
  const res = await fetchWithTimeout(`${BASE}/api/rooms/${roomId}/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId, drawTimer, guessTimer, wordPackId }),
  });
  await json(res);
}

export async function pollRoom(roomId: string, playerId: string): Promise<PollResponse> {
  return retryWithBackoff(async () => {
    const res = await fetchWithTimeout(`${BASE}/api/rooms/${roomId}/poll?playerId=${playerId}`);
    return json(res);
  }, {
    maxRetries: 2,
    initialDelayMs: 500,
  });
}

export async function submitEntry(
  roomId: string,
  playerId: string,
  chainId: string,
  round: number,
  type: string,
  content: string
): Promise<void> {
  return retryWithBackoff(async () => {
    const res = await fetchWithTimeout(`${BASE}/api/rooms/${roomId}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId, chainId, round, type, content }),
    });
    await json(res);
  }, {
    maxRetries: 3,
    initialDelayMs: 1000,
  }).catch(async (error: unknown) => {
    // An earlier attempt may have arrived although the answer was lost, and is then rejected as a duplicate
    if (error instanceof ApiError && error.status === 400 && await isRoundSubmitted(roomId, playerId, round)) return;
    throw error;
  });
}

async function isRoundSubmitted(roomId: string, playerId: string, round: number): Promise<boolean> {
  const room = await pollRoom(roomId, playerId).catch(() => null);
  if (!room) return false;
  return room.status !== 'ACTIVE' || room.currentRound > round || (room.currentRound === round && room.hasSubmitted);
}

export async function uploadDrawing(
  roomId: string,
  chainId: string,
  round: number,
  blob: Blob
): Promise<string> {
  return retryWithBackoff(async () => {
    const form = new FormData();
    form.append('roomId', roomId);
    form.append('chainId', chainId);
    form.append('round', round.toString());
    form.append('file', blob, 'drawing.png');
    const res = await fetchWithTimeout(`${BASE}/api/drawings/upload`, { method: 'POST', body: form }, UPLOAD_TIMEOUT_MS);
    const data = await json<{ blobUrl: string }>(res);
    return data.blobUrl;
  }, {
    maxRetries: 3,
    initialDelayMs: 1000,
  });
}

export async function getRevealData(roomId: string): Promise<RevealResponse> {
  return retryWithBackoff(async () => {
    const res = await fetchWithTimeout(`${BASE}/api/rooms/${roomId}/reveal`);
    return json(res);
  }, {
    maxRetries: 2,
    initialDelayMs: 500,
  });
}

export async function advanceReveal(roomId: string, playerId: string, step: number): Promise<{ revealStep: number }> {
  const res = await fetchWithTimeout(`${BASE}/api/rooms/${roomId}/reveal/next`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId, step }),
  });
  return json(res);
}

export async function getGalleryDrawings(count = 8): Promise<GalleryDrawing[]> {
  const res = await fetchWithTimeout(`${BASE}/api/drawings/gallery?count=${count}`);
  if (!res.ok) return [];
  return res.json();
}

export async function playAgain(roomId: string, playerId: string): Promise<{ roomId: string; roomCode: string; playerId: string }> {
  const res = await fetchWithTimeout(`${BASE}/api/rooms/${roomId}/play-again`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId }),
  });
  return json(res);
}

export async function markDone(roomId: string, playerId: string): Promise<void> {
  const res = await fetchWithTimeout(`${BASE}/api/rooms/${roomId}/done`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId }),
  });
  await json(res);
}

// Auth API
export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterRequest {
  email: string;
  password: string;
  displayName: string;
}

export interface LoginResponse {
  token: string;
  user: {
    id: string;
    email: string;
    displayName: string;
  };
}

export interface AuthResponse {
  id: string;
  email: string;
  displayName: string;
  createdAt?: string;
  lastLoginAt?: string;
}

export async function login(data: LoginRequest): Promise<LoginResponse> {
  const res = await fetchWithTimeout(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return json(res);
}

export async function register(data: RegisterRequest): Promise<LoginResponse> {
  const res = await fetchWithTimeout(`${BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return json(res);
}

export async function checkSession(): Promise<AuthResponse | null> {
  const token = localStorage.getItem('authToken');
  if (!token) return null;

  try {
    const res = await fetchWithTimeout(`${BASE}/api/auth/me`, {
      headers: { 'Authorization': `Bearer ${token}` },
    });
    return await json(res);
  } catch (error: unknown) {
    // Stay logged in when the connection or the server fails
    if (error instanceof ApiError && error.status < 500) localStorage.removeItem('authToken');
    return null;
  }
}

export async function logout(): Promise<void> {
  localStorage.removeItem('authToken');
}

// Payment API
export interface SubscriptionResponse {
  isPremium: boolean;
  status: string;
  currentPeriodEnd?: string;
}

export async function createCheckout(): Promise<{ url: string }> {
  const token = localStorage.getItem('authToken');
  if (!token) throw new Error('Not authenticated');

  const res = await fetchWithTimeout(`${BASE}/api/payments/create-checkout`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });
  return json(res);
}

export async function getSubscription(): Promise<SubscriptionResponse> {
  const token = localStorage.getItem('authToken');
  if (!token) throw new Error('Not authenticated');

  const res = await fetchWithTimeout(`${BASE}/api/payments/subscription`, {
    headers: { 'Authorization': `Bearer ${token}` },
  });
  return json(res);
}

export async function createPortalSession(): Promise<{ url: string }> {
  const token = localStorage.getItem('authToken');
  if (!token) throw new Error('Not authenticated');

  const res = await fetchWithTimeout(`${BASE}/api/payments/portal`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });
  return json(res);
}

// Word Pack API
export async function getWordPacks(): Promise<WordPack[]> {
  const token = localStorage.getItem('authToken');
  const headers: HeadersInit = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetchWithTimeout(`${BASE}/api/word-packs`, { headers });
  return json(res);
}

export async function getWordPack(id: string): Promise<WordPack> {
  const token = localStorage.getItem('authToken');
  const headers: HeadersInit = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetchWithTimeout(`${BASE}/api/word-packs/${id}`, { headers });
  return json(res);
}

export async function getRandomWordFromPack(id: string): Promise<{ word: string }> {
  const token = localStorage.getItem('authToken');
  const headers: HeadersInit = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetchWithTimeout(`${BASE}/api/word-packs/${id}/random-word`, { headers });
  return json(res);
}

// OG Image API
export interface GenerateOgImageRequest {
  roomCode: string;
  playerCount: number;
  roundCount: number;
}

export async function generateOgImage(data: GenerateOgImageRequest): Promise<{ imageUrl: string }> {
  const res = await fetchWithTimeout(`${BASE}/api/og-images/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return json(res);
}

// Public Rooms API
export async function getPublicRooms(): Promise<PublicRoomDto[]> {
  const res = await fetchWithTimeout(`${BASE}/api/rooms/public`);
  if (!res.ok) return [];
  const data = await res.json();
  return data.rooms ?? [];
}
