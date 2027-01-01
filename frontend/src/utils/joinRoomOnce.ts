import { joinRoom } from '../api';
import type { JoinRoomResponse } from '../types';

/**
 * Joins a room. If it fails, the next attempt at the same room uses the same player id, also after a reload,
 * so the player does not join twice when the first attempt arrived but its answer was lost.
 */
export async function joinRoomOnce(roomCode: string, name: string): Promise<JoinRoomResponse> {
  const key = `joinId:${roomCode}`;
  let id = sessionStorage.getItem(key);
  if (!id) {
    // crypto.randomUUID only works on HTTPS and localhost
    id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    sessionStorage.setItem(key, id);
  }
  const joined = await joinRoom(roomCode, name, id);
  sessionStorage.removeItem(key);
  return joined;
}
