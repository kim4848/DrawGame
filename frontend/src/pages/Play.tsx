import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { submitEntry, uploadDrawing, getRandomWordFromPack, getRoomState } from '../api';
import { useGameStore } from '../store/gameStore';
import { useRoomPoll } from '../hooks/useRoomPoll';
import DrawCanvas from '../components/DrawCanvas';
import GuessInput from '../components/GuessInput';
import Timer from '../components/Timer';
import ConfirmModal from '../components/ConfirmModal';
import AdBanner from '../components/AdBanner';
import { addToast } from '../store/toastStore';
import { getRandomWord, type RandomWord } from '../utils/wordGenerator';
import { setGameContext } from '../config/sentry';
import { MetaTags } from '../components/MetaTags';
import { metaPresets } from '../config/metaPresets';
import { drawingKey } from '../utils/savedDrawing';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export default function Play() {
  const navigate = useNavigate();
  const {
    roomId, roomCode, playerId, roomStatus, currentRound, totalRounds, roundType,
    assignment, hasSubmitted, drawTimer, guessTimer, wordPackId, players
  } = useGameStore();

  const [submittingRound, setSubmittingRound] = useState<number | null>(null);
  const [wordInput, setWordInput] = useState('');
  const [wordEmoji, setWordEmoji] = useState('');
  const [guessInput, setGuessInput] = useState('');
  // Remembered per round, since the answer can arrive after the next round has begun
  const [submittedRound, setSubmittedRound] = useState<number | null>(null);
  const [expiredRound, setExpiredRound] = useState<number | null>(null);
  const latestAttempt = useRef(0);
  const lastAttemptFailed = useRef(false);
  const errorShownForRound = useRef<number | null>(null);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [pendingNavigation, setPendingNavigation] = useState<string | null>(null);

  const { isConnected } = useRoomPoll();

  const handleDiceClick = async () => {
    try {
      if (wordPackId) {
        const { word } = await getRandomWordFromPack(wordPackId);
        setWordInput(word);
        setWordEmoji(''); // Word packs don't include emojis
      } else {
        const r: RandomWord = getRandomWord();
        setWordInput(r.word);
        setWordEmoji(r.emoji);
      }
    } catch (error: unknown) {
      // Fall back to hardcoded words if API fails
      const r: RandomWord = getRandomWord();
      setWordInput(r.word);
      setWordEmoji(r.emoji);
      if (error instanceof Error && error.message?.includes('premium')) {
        addToast('Denne ordpakke kræver premium abonnement', 'error');
      }
    }
  };

  useEffect(() => {
    if (!roomId || !playerId) {
      navigate('/');
      return;
    }
    if (roomStatus === 'REVEAL') navigate('/reveal');
    if (roomStatus === 'DONE') navigate('/');
  }, [roomId, playerId, roomStatus, navigate]);

  // Update Sentry game context for better error tracking
  useEffect(() => {
    const roomCode = localStorage.getItem('myRoomCode') ?? undefined;
    setGameContext(
      roomId ?? undefined,
      roomCode,
      playerId ?? undefined
    );
  }, [roomId, playerId]);

  // Prevent accidental browser close/refresh during active game
  useEffect(() => {
    if (roomStatus !== 'ACTIVE') return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = ''; // Required for Chrome
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [roomStatus]);

  const [lastResetRound, setLastResetRound] = useState(currentRound);
  if (lastResetRound !== currentRound) {
    setLastResetRound(currentRound);
    setWordInput('');
    setWordEmoji('');
    setGuessInput('');
  }

  const isSubmitted = submittedRound === currentRound || hasSubmitted;
  const submitting = submittingRound === currentRound;

  const handleSubmitError = useCallback((attempt: number, round: number, message: string, auto: boolean) => {
    if (useGameStore.getState().currentRound !== round || attempt !== latestAttempt.current) return;
    if (!auto || errorShownForRound.current !== round) addToast(message, 'error');
    errorShownForRound.current = round;
    lastAttemptFailed.current = true;
    setSubmittingRound(null);
  }, []);

  const handleWordSubmit = useCallback(async (auto = false) => {
    if (!roomId || !playerId || !assignment || submitting) return;
    setSubmittingRound(currentRound);
    const attempt = ++latestAttempt.current;
    try {
      const content = wordInput.trim() || '(intet ord)';
      await submitEntry(roomId, playerId, assignment.chainId, currentRound, 'WORD', content);
      setSubmittedRound(currentRound);
    } catch {
      handleSubmitError(attempt, currentRound, 'Kunne ikke indsende. Prøv igen.', auto);
    }
  }, [roomId, playerId, assignment, currentRound, wordInput, submitting, handleSubmitError]);

  const handleDrawSubmit = useCallback(async (blob: Blob, auto = false) => {
    if (!roomId || !playerId || !assignment || submitting) return;
    setSubmittingRound(currentRound);
    const attempt = ++latestAttempt.current;
    try {
      const blobUrl = await uploadDrawing(roomId, assignment.chainId, currentRound, blob);
      await submitEntry(roomId, playerId, assignment.chainId, currentRound, 'DRAW', blobUrl);
      setSubmittedRound(currentRound);
    } catch {
      handleSubmitError(attempt, currentRound, 'Kunne ikke indsende tegning. Prøv igen.', auto);
    }
  }, [roomId, playerId, assignment, currentRound, submitting, handleSubmitError]);

  const handleGuessSubmit = useCallback(async (guess: string, auto = false) => {
    if (!roomId || !playerId || !assignment || submitting) return;
    setSubmittingRound(currentRound);
    const attempt = ++latestAttempt.current;
    try {
      await submitEntry(roomId, playerId, assignment.chainId, currentRound, 'GUESS', guess);
      setSubmittedRound(currentRound);
    } catch {
      handleSubmitError(attempt, currentRound, 'Kunne ikke indsende gæt. Prøv igen.', auto);
    }
  }, [roomId, playerId, assignment, currentRound, submitting, handleSubmitError]);

  /** Submits what the player has made so far. */
  const autoSubmit = useCallback(() => {
    if (roundType === 'WORD') {
      handleWordSubmit(true);
    } else if (roundType === 'DRAW') {
      // The color picker is also a canvas
      const canvas = document.querySelector<HTMLCanvasElement>('canvas[role="img"]');
      canvas?.toBlob((blob) => {
        if (blob) handleDrawSubmit(blob, true);
      }, 'image/png');
    } else if (roundType === 'GUESS') {
      handleGuessSubmit(guessInput.trim() || '(intet gæt)', true);
    }
  }, [roundType, handleWordSubmit, handleDrawSubmit, handleGuessSubmit, guessInput]);

  const autoSubmitRef = useRef(autoSubmit);
  useEffect(() => {
    autoSubmitRef.current = autoSubmit;
  }, [autoSubmit]);

  // When the time is up, the others wait for this player, so keep trying until the entry has arrived.
  // Checking the connection first lets the player edit until it works, and then sends the newest content.
  const mustSubmit = expiredRound === currentRound && !isSubmitted;
  useEffect(() => {
    if (!mustSubmit || !roomCode) return;
    let active = true;
    let connectionFailed = false;

    const run = async () => {
      if (lastAttemptFailed.current) await sleep(2000);
      lastAttemptFailed.current = false;
      while (active) {
        const connected = await getRoomState(roomCode).then(() => true, () => false);
        if (!active) return;
        if (!connected) {
          connectionFailed = true;
          await sleep(1000);
          continue;
        }
        if (!submitting) {
          autoSubmitRef.current();
        } else if (connectionFailed) {
          // The call from before the connection failed may hang for long, so stop waiting for it.
          // The server only keeps one entry if it arrives after all.
          latestAttempt.current++;
          setSubmittingRound(null);
        }
        await sleep(2000);
      }
    };
    run();

    return () => { active = false; };
  }, [mustSubmit, submitting, roomCode, currentRound]);

  if (isSubmitted) {
    // Right after submitting, the last poll still lists this player as missing
    const missingNames = players
      .filter((p) => !p.hasSubmitted && p.id !== playerId)
      .map((p) => p.name)
      .join(', ');

    return (
      <div className="clay-bg flex flex-col items-center justify-center p-4 min-h-screen">
        <div className="clay-card p-6 sm:p-8 text-center max-w-sm">
          <div className="text-4xl mb-4 animate-clay-bounce">&#9203;</div>
          <h2 className="font-heading text-xl sm:text-2xl font-semibold text-warm-dark">Venter på de andre spillere...</h2>
          <p className="text-warm-mid mt-2 text-sm sm:text-base">Runde {currentRound + 1} af {totalRounds}</p>
          {missingNames && (
            <p className="text-warm-dark font-medium mt-3 text-sm sm:text-base wrap-anywhere">Mangler: {missingNames}</p>
          )}
          {!isConnected && (
            <p className="text-red-600 mt-3 text-xs">⚠️ Ingen forbindelse</p>
          )}
        </div>
        {/* Ad banner for free tier users during waiting period */}
        <AdBanner />
      </div>
    );
  }

  const timerSeconds = roundType === 'DRAW' ? drawTimer : guessTimer;

  return (
    <>
      <MetaTags {...metaPresets.play} />
      <div className="clay-bg flex flex-col items-center p-2 sm:p-4">
        <div className="w-full max-w-2xl">
          <div className="sticky top-0 z-10 bg-cream/95 backdrop-blur-sm py-2 sm:py-0 sm:bg-transparent flex justify-between items-center min-h-12 lg:min-h-0 mb-2 sm:mb-4 pl-2 pr-16 sm:pl-0 lg:pr-0 -mx-2 sm:mx-0">
          <div className="flex items-center gap-2">
            <p className="text-warm-mid font-heading font-medium text-sm sm:text-base">Runde {currentRound + 1} af {totalRounds}</p>
            {!isConnected && (
              <span className="text-red-600 text-xs" title="Ingen forbindelse">⚠️</span>
            )}
          </div>
          <Timer key={`${currentRound}-${roundType}`} seconds={timerSeconds} onExpire={() => setExpiredRound(currentRound)} />
        </div>

        {roundType === 'WORD' && (
          <div className="flex flex-col items-center gap-4 px-2">
            <h2 className="font-heading text-lg sm:text-xl font-semibold text-warm-dark text-center">Skriv et ord eller en sætning</h2>
            <div className="w-full max-w-md flex gap-2">
              <input
                type="text"
                value={wordInput}
                onChange={(e) => { setWordInput(e.target.value); setWordEmoji(''); }}
                onKeyDown={(e) => e.key === 'Enter' && wordInput.trim() && handleWordSubmit()}
                placeholder="F.eks. 'En kat på et tag'"
                readOnly={submitting}
                className="clay-input flex-1 px-4 py-3 text-base sm:text-lg"
                autoFocus
                autoComplete="off"
                autoCapitalize="sentences"
              />
              <button
                type="button"
                onClick={handleDiceClick}
                disabled={submitting}
                title="Få et tilfældigt ord"
                className="clay-btn clay-btn-accent px-3 py-3 text-xl min-h-[52px] min-w-[52px]"
                aria-label="Få et tilfældigt ord"
              >
                🎲
              </button>
            </div>
            {wordEmoji && (
              <div className="text-6xl animate-clay-bounce">{wordEmoji}</div>
            )}
            <button
              onClick={() => handleWordSubmit()}
              disabled={submitting || !wordInput.trim()}
              className="clay-btn clay-btn-primary px-8 py-3 text-lg min-h-[48px] w-full sm:w-auto max-w-xs relative"
            >
              {submitting ? (
                <>
                  <span className="opacity-50">Indsender</span>
                  <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xl animate-spin">⏳</span>
                </>
              ) : (
                'Indsend'
              )}
            </button>
          </div>
        )}

        {roundType === 'DRAW' && assignment?.content && (
          <DrawCanvas
            key={currentRound}
            saveKey={drawingKey(roomId, playerId, currentRound)}
            prompt={assignment.content}
            onSubmit={(blob) => handleDrawSubmit(blob)}
            disabled={submitting}
          />
        )}

        {roundType === 'GUESS' && assignment && (
          <GuessInput
            imageUrl={assignment.content}
            onSubmit={(guess) => handleGuessSubmit(guess)}
            disabled={submitting}
            guess={guessInput}
            onGuessChange={setGuessInput}
          />
        )}
      </div>

      <ConfirmModal
        isOpen={showExitConfirm}
        title="Forlad spillet?"
        message="Du er i gang med et aktivt spil. Er du sikker på at du vil forlade?"
        confirmText="Ja, forlad"
        cancelText="Bliv"
        onConfirm={() => {
          setShowExitConfirm(false);
          if (pendingNavigation) {
            navigate(pendingNavigation);
          }
        }}
        onCancel={() => {
          setShowExitConfirm(false);
          setPendingNavigation(null);
        }}
      />
      </div>
    </>
  );
}
