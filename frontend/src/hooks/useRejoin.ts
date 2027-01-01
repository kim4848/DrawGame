import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, rejoinRoom } from '../api';
import { useGameStore } from '../store/gameStore';

const PAGES: Record<string, string> = { LOBBY: '/lobby', ACTIVE: '/play', REVEAL: '/reveal' };

/** Takes the player back to the game stored on this device. */
export function useRejoin() {
  const navigate = useNavigate();
  const { playerId, roomCode, setRoom, clear } = useGameStore();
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
        clear();
        return 'Spillet er slut eller findes ikke længere.';
      }
      return 'Kunne ikke få forbindelse til spillet. Prøv igen.';
    } finally {
      setRejoining(false);
    }
  };

  return { rejoin, rejoining };
}
