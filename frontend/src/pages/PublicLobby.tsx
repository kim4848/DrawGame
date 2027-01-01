import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { getPublicRooms } from '../api';
import { useGameStore } from '../store/gameStore';
import { addToast } from '../store/toastStore';
import AdBanner from '../components/AdBanner';
import { MetaTags } from '../components/MetaTags';
import { metaPresets } from '../config/metaPresets';
import { analytics } from '../utils/analytics';
import { joinRoomOnce } from '../utils/joinRoomOnce';
import type { PublicRoomDto } from '../types';

export default function PublicLobby() {
  const navigate = useNavigate();
  const { setPlayer, setRoom, setHostId } = useGameStore();

  const [name, setName] = useState('');
  const [publicRooms, setPublicRooms] = useState<PublicRoomDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [joining, setJoining] = useState<string | null>(null);

  // Fetch public rooms
  const fetchPublicRooms = async () => {
    try {
      const rooms = await getPublicRooms();
      setPublicRooms(rooms);
    } catch (e) {
      console.error('Failed to fetch public rooms:', e);
    }
  };

  // Initial fetch
  useEffect(() => {
    fetchPublicRooms();
  }, []);

  // Auto-refresh every 3 seconds
  useEffect(() => {
    const interval = setInterval(fetchPublicRooms, 3000);
    return () => clearInterval(interval);
  }, []);

  const handleJoin = async (roomCode: string) => {
    if (!name.trim()) {
      addToast('Indtast dit navn', 'error');
      return;
    }

    setJoining(roomCode);
    setLoading(true);

    try {
      const res = await joinRoomOnce(roomCode, name.trim());
      setPlayer(res.playerId);
      setRoom(res.roomId, roomCode);
      setHostId('');
      analytics.rumTiltrådt();
      navigate('/lobby');
    } catch (e: unknown) {
      addToast(
        (e instanceof Error && e.message) || 'Kunne ikke deltage i spillet.',
        'error'
      );
    } finally {
      setLoading(false);
      setJoining(null);
    }
  };

  return (
    <>
      <MetaTags {...metaPresets.home} />
      <div className="clay-bg flex flex-col items-center justify-center p-4 min-h-screen">
        <div className="w-full max-w-2xl">
          <div className="flex items-center justify-between mb-6">
            <button
              onClick={() => navigate('/')}
              className="text-coral hover:text-coral-dark underline text-sm font-semibold min-h-[44px] px-4 py-2"
            >
              Tilbage
            </button>
            <h1 className="font-heading text-3xl sm:text-4xl font-bold text-warm-dark text-center flex-1">
              Find offentlige spil
            </h1>
            <div className="w-24" /> {/* Spacer for centering */}
          </div>

          <div className="mb-6">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Dit navn"
              className="clay-input w-full px-4 py-3 text-base sm:text-lg"
              maxLength={20}
              autoComplete="name"
              autoCapitalize="words"
            />
          </div>

          <AdBanner />

          {publicRooms.length === 0 ? (
            <div className="clay-card p-8 text-center">
              <p className="text-warm-mid text-lg mb-2">Ingen offentlige spil</p>
              <p className="text-warm-mid text-sm mb-4">
                Vær den første til at oprette et!
              </p>
              <button
                onClick={() => navigate('/')}
                className="clay-btn clay-btn-primary py-3 px-6 min-h-[48px]"
              >
                Opret et offentligt spil
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {publicRooms.map((room) => {
                const isFull = room.currentPlayers >= room.maxPlayers;
                const isJoining = joining === room.roomCode;

                return (
                  <div
                    key={room.roomCode}
                    className="clay-card p-4 flex items-center justify-between gap-4"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-3 mb-1">
                        <h3 className="font-heading text-lg font-bold text-warm-dark truncate">
                          {room.hostName}
                        </h3>
                        <span className="font-heading text-sm font-bold text-warm-mid tracking-widest">
                          {room.roomCode}
                        </span>
                      </div>
                      <p className="text-sm text-warm-mid">
                        {room.currentPlayers}/{room.maxPlayers} spillere
                      </p>
                    </div>

                    <button
                      onClick={() => handleJoin(room.roomCode)}
                      disabled={loading || isFull || !name.trim()}
                      className={`clay-btn ${
                        isFull
                          ? 'clay-btn-secondary opacity-50'
                          : 'clay-btn-primary'
                      } py-2 px-6 min-h-[44px] whitespace-nowrap`}
                    >
                      {isJoining ? 'Deltager...' : isFull ? 'Fuldt' : 'Deltag'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
