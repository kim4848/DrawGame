import { create } from 'zustand';
import type { PlayerDto, AssignmentDto, PollResponse } from '../types';
import { discardDrawing, drawingKey } from '../utils/savedDrawing';
import { safeLocalStorageGet } from '../utils/network';

interface GameState {
  playerId: string | null;
  roomId: string | null;
  roomCode: string | null;
  hostId: string | null;
  roomStatus: 'LOBBY' | 'ACTIVE' | 'REVEAL' | 'DONE' | null;
  currentRound: number;
  totalRounds: number;
  roundType: 'WORD' | 'DRAW' | 'GUESS' | null;
  players: PlayerDto[];
  assignment: AssignmentDto | null;
  allSubmitted: boolean;
  hasSubmitted: boolean;
  drawTimer: number;
  guessTimer: number;
  nextRoomCode: string | null;
  wordPackId: string | null;
  /** Cards everyone has moved past in the reveal, or null until the server has told us. */
  revealStep: number | null;
  canAdvanceReveal: boolean;
  /** Code of the room the host has removed the player from, until they enter a room again. */
  removedFromRoom: string | null;

  setPlayer: (id: string) => void;
  setRoom: (id: string, code: string) => void;
  setHostId: (id: string) => void;
  setRevealStep: (step: number) => void;
  updateFromPoll: (data: PollResponse) => void;
  leaveAsRemoved: () => void;
  clear: () => void;
}

function loadFromStorage() {
  return {
    playerId: safeLocalStorageGet('myPlayerId'),
    roomId: safeLocalStorageGet('myRoomId'),
    roomCode: safeLocalStorageGet('myRoomCode'),
    hostId: safeLocalStorageGet('myHostId'),
  };
}

export const useGameStore = create<GameState>((set, get) => ({
  ...loadFromStorage(),
  roomStatus: null,
  currentRound: 0,
  totalRounds: 0,
  roundType: null,
  players: [],
  assignment: null,
  allSubmitted: false,
  hasSubmitted: false,
  drawTimer: 90,
  guessTimer: 30,
  nextRoomCode: null,
  wordPackId: null,
  revealStep: null,
  canAdvanceReveal: false,
  removedFromRoom: null,

  setPlayer: (id) => {
    localStorage.setItem('myPlayerId', id);
    set({ playerId: id });
  },

  setRoom: (id, code) => {
    localStorage.setItem('myRoomId', id);
    localStorage.setItem('myRoomCode', code);
    // Polling stops when the status is DONE, so the status of the previous room must not follow along
    set({
      roomId: id,
      roomCode: code,
      roomStatus: null,
      players: [],
      nextRoomCode: null,
      revealStep: null,
      canAdvanceReveal: false,
      removedFromRoom: null,
    });
  },

  setHostId: (id) => {
    localStorage.setItem('myHostId', id);
    set({ hostId: id });
  },

  // The reveal only moves forward, so a poll that was sent before a press cannot move it back
  setRevealStep: (step) => set((s) => ({ revealStep: Math.max(s.revealStep ?? 0, step) })),

  updateFromPoll: (data) => {
    const { roomId, playerId } = get();
    const isDrawing = data.status === 'ACTIVE' && data.roundType === 'DRAW' && !data.hasSubmitted;
    discardDrawing(isDrawing ? drawingKey(roomId, playerId, data.currentRound) : undefined);
    set((s) => ({
      roomStatus: data.status,
      currentRound: data.currentRound,
      totalRounds: data.totalRounds,
      roundType: data.roundType,
      players: data.players,
      assignment: data.assignment,
      allSubmitted: data.allSubmitted,
      hasSubmitted: data.hasSubmitted,
      drawTimer: data.drawTimer ?? 90,
      guessTimer: data.guessTimer ?? 30,
      nextRoomCode: data.nextRoomCode ?? null,
      wordPackId: data.wordPackId ?? null,
      revealStep: Math.max(s.revealStep ?? 0, data.revealStep),
      canAdvanceReveal: data.canAdvanceReveal,
    }));
  },

  // The pages of a game lead to the front page when there is no room
  leaveAsRemoved: () => {
    const { roomCode, clear } = get();
    clear();
    set({ removedFromRoom: roomCode });
  },

  clear: () => {
    discardDrawing();
    localStorage.removeItem('myPlayerId');
    localStorage.removeItem('myRoomId');
    localStorage.removeItem('myRoomCode');
    localStorage.removeItem('myHostId');
    set({
      playerId: null,
      roomId: null,
      roomCode: null,
      hostId: null,
      roomStatus: null,
      currentRound: 0,
      totalRounds: 0,
      roundType: null,
      players: [],
      assignment: null,
      allSubmitted: false,
      hasSubmitted: false,
      drawTimer: 90,
      guessTimer: 30,
      nextRoomCode: null,
      wordPackId: null,
      revealStep: null,
      canAdvanceReveal: false,
      removedFromRoom: null,
    });
  },
}));
