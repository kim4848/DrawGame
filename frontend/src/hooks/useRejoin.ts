import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, playAgain, rejoinRoom } from '../api';
import { useGameStore } from '../store/gameStore';
import { findGame, type NextGame } from '../utils/findGame';
import { joinRoomOnce } from '../utils/joinRoomOnce';

const PAGES: Record<string, string> = { LOBBY: '/lobby', ACTIVE: '/play', REVEAL: '/reveal' };
const NO_CONNECTION = 'Kunne ikke få forbindelse til spillet. Prøv igen.';

/** Takes the player back to the game stored on this device, or on to the one that follows it. */
export function useRejoin() {
  const navigate = useNavigate();
  const { roomId, playerId, roomCode, hostId, setPlayer, setRoom, setHostId, clear } = useGameStore();
  const [rejoining, setRejoining] = useState(false);

  /** Returns a message for the player if it failed, otherwise null. */
  const rejoin = async (): Promise<string | null> => {
    if (!playerId || !roomCode || rejoining) return null;
    setRejoining(true);
    try {
      const res = await rejoinRoom(roomCode, playerId);
      setRoom(res.roomId, roomCode);
      navigate(PAGES[res.status] ?? '/');
      return null;
    } catch (e: unknown) {
      // Only give up the player's place when the server says so, not when the connection fails
      if (e instanceof ApiError && e.status === 404) {
        const game = roomId ? await findGame(roomId, roomCode, playerId).catch(() => null) : { status: 'over' };
        if (!game) return NO_CONNECTION;
        if (game.status === 'next') return 'Spillet er slut. Tryk på "Deltag i næste spil" på forsiden.';
        clear();
        return 'Spillet er slut eller findes ikke længere.';
      }
      return NO_CONNECTION;
    } finally {
      setRejoining(false);
    }
  };

  /** Returns a message for the player if it failed, otherwise null. */
  const joinNext = async (next: NextGame): Promise<string | null> => {
    if (!roomId || !playerId || rejoining) return null;
    setRejoining(true);
    try {
      // The host already has a place in the new room, and gets it by asking again
      const isHost = playerId === hostId;
      const joined = isHost ? await playAgain(roomId, playerId) : await joinRoomOnce(next.roomCode, next.playerName);
      setPlayer(joined.playerId);
      setRoom(joined.roomId, next.roomCode);
      setHostId(isHost ? joined.playerId : '');
      navigate('/lobby');
      return null;
    } catch (e: unknown) {
      return e instanceof ApiError && e.status < 500 ? e.message : NO_CONNECTION;
    } finally {
      setRejoining(false);
    }
  };

  return { rejoin, joinNext, rejoining };
}
