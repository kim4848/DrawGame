import { useEffect, useState } from 'react';
import { ApiError, getRoomState } from '../api';
import { useRejoin } from '../hooks/useRejoin';
import { addToast } from '../store/toastStore';

interface Props {
  roomCode: string;
  playerId: string;
}

/** Offers the way back to an unfinished game. Shows nothing if the game is over or unknown. */
export default function ContinueGame({ roomCode, playerId }: Props) {
  const [game, setGame] = useState<'checking' | 'open' | 'over'>('checking');
  const { rejoin, rejoining } = useRejoin();

  useEffect(() => {
    let active = true;
    getRoomState(roomCode)
      .then((room) => room.status !== 'DONE' && room.players.some((p) => p.id === playerId))
      // Without an answer the game may still be running, so let the player try
      .catch((e: unknown) => !(e instanceof ApiError && e.status === 404))
      .then((isOpen) => {
        if (active) setGame(isOpen ? 'open' : 'over');
      });
    return () => {
      active = false;
    };
  }, [roomCode, playerId]);

  if (game === 'over') return null;

  const handleClick = async () => {
    const error = await rejoin();
    if (error) addToast(error, 'error');
  };

  return (
    <div className="w-full max-w-md px-2 mb-4 min-h-[48px] flex items-center justify-center">
      {game === 'checking' ? (
        <p className="text-warm-mid text-sm font-medium" role="status">Leder efter dit spil...</p>
      ) : (
        <button
          onClick={handleClick}
          disabled={rejoining}
          className="clay-btn clay-btn-accent w-full py-3 text-lg min-h-[48px]"
        >
          {rejoining ? 'Genopretter...' : `Fortsæt spillet (${roomCode})`}
        </button>
      )}
    </div>
  );
}
