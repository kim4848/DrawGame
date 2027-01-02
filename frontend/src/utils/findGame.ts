import { ApiError, getRoomState, pollRoom } from '../api';

export interface NextGame {
  roomCode: string;
  /** The player's name in the game that ended. */
  playerName: string;
}

export type FoundGame = { status: 'open' | 'over' } | ({ status: 'next' } & NextGame);

async function getRoom(roomCode: string) {
  try {
    return await getRoomState(roomCode);
  } catch (e: unknown) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

/**
 * Finds out what the player can go back to: their own game while it is unfinished, or the follow-up game while
 * it is still in the lobby. Throws if the server cannot be reached.
 */
export async function findGame(roomId: string, roomCode: string, playerId: string): Promise<FoundGame> {
  const room = await getRoom(roomCode);
  const player = room?.players.find((p) => p.id === playerId);
  if (!room || !player) return { status: 'over' };
  if (room.status !== 'DONE') return { status: 'open' };

  // From the poll and not the room state, which anyone with the old link can read
  const { nextRoomCode } = await pollRoom(roomId, playerId);
  if (!nextRoomCode || (await getRoom(nextRoomCode))?.status !== 'LOBBY') return { status: 'over' };
  return { status: 'next', roomCode: nextRoomCode, playerName: player.name };
}
