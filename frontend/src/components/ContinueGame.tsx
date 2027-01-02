import { useCallback, useEffect, useRef, useState } from 'react';
import { useRejoin } from '../hooks/useRejoin';
import { addToast } from '../store/toastStore';
import { findGame, type FoundGame } from '../utils/findGame';

interface Props {
  roomId: string;
  roomCode: string;
  playerId: string;
}

/** Offers the way back to an unfinished game, or on to the next one. Shows nothing if there is neither. */
export default function ContinueGame({ roomId, roomCode, playerId }: Props) {
  const [game, setGame] = useState<FoundGame | { status: 'checking' }>({ status: 'checking' });
  const { rejoin, joinNext, rejoining } = useRejoin();
  const shownRef = useRef(true);

  const check = useCallback(() => {
    findGame(roomId, roomCode, playerId)
      // Without an answer the game may still be running, so let the player try
      .catch((): FoundGame | null => null)
      .then((found) => {
        if (shownRef.current) setGame((current) => found ?? (current.status === 'checking' ? { status: 'open' } : current));
      });
  }, [roomId, roomCode, playerId]);

  useEffect(() => {
    shownRef.current = true;
    check();
    return () => {
      shownRef.current = false;
    };
  }, [check]);

  if (game.status === 'over') return null;

  const handleClick = async () => {
    const error = await (game.status === 'next' ? joinNext(game) : rejoin());
    if (!error) return;
    addToast(error, 'error');
    check(); // The game may have ended or started in the meantime
  };

  const label = game.status === 'next' ? `Deltag i næste spil (${game.roomCode})` : `Fortsæt spillet (${roomCode})`;

  return (
    <div className="w-full max-w-md px-2 mb-4 min-h-[48px] flex items-center justify-center">
      {game.status === 'checking' ? (
        <p className="text-warm-mid text-sm font-medium" role="status">Leder efter dit spil...</p>
      ) : (
        <button
          onClick={handleClick}
          disabled={rejoining}
          className="clay-btn clay-btn-accent w-full py-3 text-lg min-h-[48px]"
        >
          {rejoining ? (game.status === 'next' ? 'Deltager...' : 'Genopretter...') : label}
        </button>
      )}
    </div>
  );
}
