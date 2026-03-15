/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Chess, Square, Move } from 'chess.js';
import { motion, AnimatePresence } from 'motion/react';
import { Trophy, Skull, RotateCcw, Menu, Maximize2, Users, Bot } from 'lucide-react';

// --- Constants & Types ---
const PIECE_IMAGES: Record<string, string> = {
  wp: 'https://upload.wikimedia.org/wikipedia/commons/4/45/Chess_plt45.svg',
  wr: 'https://upload.wikimedia.org/wikipedia/commons/7/72/Chess_rlt45.svg',
  wn: 'https://upload.wikimedia.org/wikipedia/commons/7/70/Chess_nlt45.svg',
  wb: 'https://upload.wikimedia.org/wikipedia/commons/b/b1/Chess_blt45.svg',
  wq: 'https://upload.wikimedia.org/wikipedia/commons/1/15/Chess_qlt45.svg',
  wk: 'https://upload.wikimedia.org/wikipedia/commons/4/42/Chess_klt45.svg',
  bp: 'https://upload.wikimedia.org/wikipedia/commons/c/c7/Chess_pdt45.svg',
  br: 'https://upload.wikimedia.org/wikipedia/commons/f/ff/Chess_rdt45.svg',
  bn: 'https://upload.wikimedia.org/wikipedia/commons/e/ef/Chess_ndt45.svg',
  bb: 'https://upload.wikimedia.org/wikipedia/commons/9/98/Chess_bdt45.svg',
  bq: 'https://upload.wikimedia.org/wikipedia/commons/4/47/Chess_qdt45.svg',
  bk: 'https://upload.wikimedia.org/wikipedia/commons/f/f0/Chess_kdt45.svg',
};

const WEIGHTS: Record<string, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

// Piece-Square Tables (PST) - Values for Black (AI). White uses inverted rows.
const PST_P = [
  [0,  0,  0,  0,  0,  0,  0,  0],
  [50, 50, 50, 50, 50, 50, 50, 50],
  [10, 10, 20, 30, 30, 20, 10, 10],
  [5,  5, 10, 25, 25, 10,  5,  5],
  [0,  0,  0, 20, 20,  0,  0,  0],
  [5, -5,-10,  0,  0,-10, -5,  5],
  [5, 10, 10,-20,-20, 10, 10,  5],
  [0,  0,  0,  0,  0,  0,  0,  0]
];

const PST_N = [
  [-50,-40,-30,-30,-30,-30,-40,-50],
  [-40,-20,  0,  0,  0,  0,-20,-40],
  [-30,  0, 10, 15, 15, 10,  0,-30],
  [-30,  5, 15, 20, 20, 15,  5,-30],
  [-30,  0, 15, 20, 20, 15,  0,-30],
  [-30,  5, 10, 15, 15, 10,  5,-30],
  [-40,-20,  0,  5,  5,  0,-20,-40],
  [-50,-40,-30,-30,-30,-30,-40,-50]
];

const PST_B = [
  [-20,-10,-10,-10,-10,-10,-10,-20],
  [-10,  0,  0,  0,  0,  0,  0,-10],
  [-10,  0,  5, 10, 10,  5,  0,-10],
  [-10,  5,  5, 10, 10,  5,  5,-10],
  [-10,  0, 10, 10, 10, 10,  0,-10],
  [-10, 10, 10, 10, 10, 10, 10,-10],
  [-10,  5,  0,  0,  0,  0,  5,-10],
  [-20,-10,-10,-10,-10,-10,-10,-20]
];

const PST_K = [
  [-30,-40,-40,-50,-50,-40,-40,-30],
  [-30,-40,-40,-50,-50,-40,-40,-30],
  [-30,-40,-40,-50,-50,-40,-40,-30],
  [-30,-40,-40,-50,-50,-40,-40,-30],
  [-20,-30,-30,-40,-40,-30,-30,-20],
  [-10,-20,-20,-20,-20,-20,-20,-10],
  [ 20, 20,  0,  0,  0,  0, 20, 20],
  [ 20, 30, 10,  0,  0, 10, 30, 20]
];

type GameMode = 'pve' | 'pvp' | null;
type Difficulty = 'easy' | 'medium' | 'hard';

export default function App() {
  const [game, setGame] = useState(new Chess());
  const [mode, setMode] = useState<GameMode>(null);
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [showDifficultySelect, setShowDifficultySelect] = useState(false);
  const [selectedSq, setSelectedSq] = useState<Square | null>(null);
  const [possibleMoves, setPossibleMoves] = useState<Move[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const [isAiThinking, setIsAiThinking] = useState(false);
  const [shouldAiMove, setShouldAiMove] = useState(false);
  const historyRef = useRef<HTMLDivElement>(null);

  // --- Captured Pieces Logic ---
  const getCapturedPieces = useCallback(() => {
    const board = game.board();
    const currentPieces: Record<string, number> = {};
    
    board.forEach(row => {
      row.forEach(sq => {
        if (sq) {
          const key = sq.color + sq.type;
          currentPieces[key] = (currentPieces[key] || 0) + 1;
        }
      });
    });

    const startingPieces: Record<string, number> = {
      wp: 8, wr: 2, wn: 2, wb: 2, wq: 1, wk: 1,
      bp: 8, br: 2, bn: 2, bb: 2, bq: 1, bk: 1
    };

    const captured: { white: string[], black: string[] } = { white: [], black: [] };

    Object.entries(startingPieces).forEach(([key, count]) => {
      const diff = count - (currentPieces[key] || 0);
      for (let i = 0; i < diff; i++) {
        if (key.startsWith('w')) {
          captured.white.push(key);
        } else {
          captured.black.push(key);
        }
      }
    });

    return captured;
  }, [game]);

  const capturedPieces = getCapturedPieces();

  // --- AI Logic ---
  const evaluate = (chess: Chess) => {
    let score = 0;
    const board = chess.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        if (p) {
          let val = WEIGHTS[p.type];
          
          // Add positional value from PST
          let pstVal = 0;
          const table = p.type === 'p' ? PST_P : p.type === 'n' ? PST_N : p.type === 'b' ? PST_B : p.type === 'k' ? PST_K : null;
          
          if (table) {
            pstVal = p.color === 'b' ? table[r][c] : table[7 - r][c];
          }
          
          val += pstVal;
          
          // Black (AI) wants positive score, White wants negative
          score += p.color === 'b' ? val : -val;
        }
      }
    }
    // Bonus for checkmate
    if (chess.isCheckmate()) {
      // If it's White's turn and they are mated, Black (AI) wins -> positive score
      score += chess.turn() === 'w' ? 50000 : -50000;
    }
    return score;
  };

  const minimax = useCallback((chess: Chess, depth: number, alpha: number, beta: number, isMax: boolean): number => {
    if (depth === 0 || chess.isGameOver()) return evaluate(chess);
    
    const moves = chess.moves();
    // Simple move ordering: captures first
    moves.sort((a, b) => {
      const isACap = a.includes('x');
      const isBCap = b.includes('x');
      if (isACap && !isBCap) return -1;
      if (!isACap && isBCap) return 1;
      return 0;
    });

    if (isMax) {
      let best = -99999;
      for (const m of moves) {
        chess.move(m);
        best = Math.max(best, minimax(chess, depth - 1, alpha, beta, !isMax));
        chess.undo();
        alpha = Math.max(alpha, best);
        if (beta <= alpha) break;
      }
      return best;
    } else {
      let best = 99999;
      for (const m of moves) {
        chess.move(m);
        best = Math.min(best, minimax(chess, depth - 1, alpha, beta, !isMax));
        chess.undo();
        beta = Math.min(beta, best);
        if (beta <= alpha) break;
      }
      return best;
    }
  }, []);

  const makeAiMove = useCallback(() => {
    const moves = game.moves();
    if (moves.length === 0) return;

    setIsAiThinking(true);
    const currentFen = game.fen();
    
    // Determine depth based on difficulty
    const depth = difficulty === 'easy' ? 1 : difficulty === 'medium' ? 2 : 3;

    setTimeout(() => {
      // Check if the game state has changed since we started thinking
      if (game.fen() !== currentFen) {
        setIsAiThinking(false);
        setShouldAiMove(false);
        return;
      }

      let bestMove = null;
      let bestVal = -99999;
      const tempGame = new Chess(game.fen());

      // Easy mode: sometimes make a random move to be "easy"
      if (difficulty === 'easy' && Math.random() < 0.3) {
        bestMove = moves[Math.floor(Math.random() * moves.length)];
      } else {
        for (const m of moves) {
          tempGame.move(m);
          const val = minimax(tempGame, depth, -100000, 100000, false);
          tempGame.undo();
          if (val > bestVal) {
            bestVal = val;
            bestMove = m;
          }
        }
      }

      const finalMove = bestMove || moves[Math.floor(Math.random() * moves.length)];
      game.move(finalMove);
      setGame(new Chess(game.fen()));
      setHistory(game.history());
      setIsAiThinking(false);
      setShouldAiMove(false);
    }, 100);
  }, [game, minimax, difficulty]);

  useEffect(() => {
    if (mode === 'pve' && game.turn() === 'b' && !game.isGameOver() && shouldAiMove) {
      makeAiMove();
    }
  }, [game, mode, makeAiMove, shouldAiMove]);

  useEffect(() => {
    if (historyRef.current) {
      historyRef.current.scrollTop = historyRef.current.scrollHeight;
    }
  }, [history]);

  // --- Handlers ---
  const handleSqClick = (pos: Square) => {
    if (game.isGameOver() || (mode === 'pve' && game.turn() === 'b' && !isAiThinking)) {
      // If it's AI turn but it's not thinking, it might be because of an undo.
      // We allow the player to move for the AI if they really want, or just wait.
      // But usually, we want to allow the player to click "Undo" again.
    }

    const piece = game.get(pos);

    if (selectedSq) {
      const moveAttempt = { from: selectedSq, to: pos, promotion: 'q' };
      try {
        const move = game.move(moveAttempt);
        if (move) {
          setSelectedSq(null);
          setPossibleMoves([]);
          setGame(new Chess(game.fen()));
          setHistory(game.history());
          if (mode === 'pve') setShouldAiMove(true);
          return;
        }
      } catch (e) {
        // Invalid move
      }
    }

    if (piece && piece.color === game.turn()) {
      setSelectedSq(pos);
      setPossibleMoves(game.moves({ square: pos, verbose: true }));
    } else {
      setSelectedSq(null);
      setPossibleMoves([]);
    }
  };

  const resetGame = () => {
    const newGame = new Chess();
    setGame(newGame);
    setHistory([]);
    setSelectedSq(null);
    setPossibleMoves([]);
    setShouldAiMove(false);
  };

  const undoMove = () => {
    if (isAiThinking) return;
    game.undo();
    // In "bittadan" mode, we only undo once.
    // We set shouldAiMove to false so the AI doesn't immediately move again
    // if we just undid its move.
    setShouldAiMove(false);
    setGame(new Chess(game.fen()));
    setHistory(game.history());
    setSelectedSq(null);
    setPossibleMoves([]);
  };

  const toggleFullScreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  const startPvE = (diff: Difficulty) => {
    setDifficulty(diff);
    setMode('pve');
    setShowDifficultySelect(false);
    resetGame();
  };

  // --- Render Helpers ---
  const renderBoard = () => {
    const board = game.board();
    const squares = [];
    const isCheck = game.inCheck();
    const isCheckmate = game.isCheckmate();
    const turn = game.turn();

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const sq = board[r][c];
        const pos = (String.fromCharCode(97 + c) + (8 - r)) as Square;
        const isDark = (r + c) % 2 === 1;
        const isSelected = selectedSq === pos;
        const move = possibleMoves.find((m) => m.to === pos);
        
        // Check indicator: Intense red pulsing glow for the king in check
        const isKingInCheck = sq?.type === 'k' && sq.color === turn && (isCheck || isCheckmate);

        squares.push(
          <div
            key={pos}
            onClick={() => handleSqClick(pos)}
            className={`
              relative flex items-center justify-center cursor-pointer
              w-full aspect-square transition-colors duration-200
              ${isDark ? 'bg-slate-600' : 'bg-slate-200'}
              ${isSelected ? 'bg-cyan-400/80' : ''}
              ${isKingInCheck ? 'bg-red-600 shadow-[inset_0_0_30px_rgba(0,0,0,0.6),0_0_20px_rgba(220,38,38,0.8)] z-30 animate-pulse' : ''}
            `}
          >
            {/* Coordinates for edge squares */}
            {c === 0 && (
              <span className={`absolute left-0.5 top-0.5 text-[8px] font-mono font-bold opacity-50 ${isDark ? 'text-slate-200' : 'text-slate-600'}`}>
                {8 - r}
              </span>
            )}
            {r === 7 && (
              <span className={`absolute right-0.5 bottom-0.5 text-[8px] font-mono font-bold opacity-50 ${isDark ? 'text-slate-200' : 'text-slate-600'}`}>
                {String.fromCharCode(97 + c)}
              </span>
            )}

            {sq && (
              <img
                src={PIECE_IMAGES[sq.color + sq.type]}
                alt={`${sq.color} ${sq.type}`}
                className={`w-[90%] h-[90%] z-10 pointer-events-none transition-transform active:scale-110 ${isKingInCheck ? 'animate-bounce' : ''}`}
                referrerPolicy="no-referrer"
              />
            )}

            {move && (
              <div
                className={`
                  absolute z-20 rounded-full
                  ${move.captured ? 'w-[85%] h-[85%] border-4 border-black/10' : 'w-[30%] h-[30%] bg-black/20'}
                `}
              />
            )}

            {/* Win/Loss Icons on the board */}
            {isCheckmate && sq?.type === 'k' && (
              <div className="absolute -top-6 z-40 drop-shadow-2xl">
                {sq.color === turn ? (
                  <motion.div initial={{ scale: 0 }} animate={{ scale: 1.2 }}>
                    <Skull className="text-red-500 w-10 h-10" />
                  </motion.div>
                ) : (
                  <motion.div initial={{ scale: 0 }} animate={{ scale: 1.2 }}>
                    <Trophy className="text-yellow-400 w-10 h-10" />
                  </motion.div>
                )}
              </div>
            )}
          </div>
        );
      }
    }
    return squares;
  };

  if (!mode) {
    return (
      <div className="fixed inset-0 bg-slate-950 flex flex-col items-center justify-center p-6 font-sans">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-slate-900/90 p-10 rounded-3xl border-4 border-cyan-400 shadow-[0_0_50px_rgba(34,211,238,0.2)] text-center max-w-md w-full"
        >
          <h1 className="text-5xl md:text-6xl font-black text-cyan-400 mb-10 tracking-widest drop-shadow-[0_0_15px_rgba(34,211,238,0.5)]">
            CHESSGAME-777
          </h1>
          
          <AnimatePresence mode="wait">
            {!showDifficultySelect ? (
              <motion.div
                key="main-menu"
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
                className="space-y-4"
              >
                <button
                  onClick={() => setShowDifficultySelect(true)}
                  className="w-full py-4 px-6 bg-transparent border-2 border-cyan-400 text-cyan-400 rounded-xl font-bold text-xl flex items-center justify-center gap-3 hover:bg-cyan-400 hover:text-slate-950 transition-all active:scale-95 shadow-lg"
                >
                  <Bot size={28} />
                  ROBOT BILAN
                </button>
                
                <button
                  onClick={() => setMode('pvp')}
                  className="w-full py-4 px-6 bg-transparent border-2 border-cyan-400 text-cyan-400 rounded-xl font-bold text-xl flex items-center justify-center gap-3 hover:bg-cyan-400 hover:text-slate-950 transition-all active:scale-95 shadow-lg"
                >
                  <Users size={28} />
                  DO'STI BILAN
                </button>
              </motion.div>
            ) : (
              <motion.div
                key="difficulty-select"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-4"
              >
                <h2 className="text-cyan-400 font-bold mb-4 text-lg uppercase tracking-widest">Qiyinchilikni tanlang</h2>
                <button
                  onClick={() => startPvE('easy')}
                  className="w-full py-3 px-6 bg-emerald-500/10 border-2 border-emerald-500 text-emerald-500 rounded-xl font-bold text-lg hover:bg-emerald-500 hover:text-slate-950 transition-all active:scale-95"
                >
                  BOSHLANG'ICH
                </button>
                <button
                  onClick={() => startPvE('medium')}
                  className="w-full py-3 px-6 bg-amber-500/10 border-2 border-amber-500 text-amber-500 rounded-xl font-bold text-lg hover:bg-amber-500 hover:text-slate-950 transition-all active:scale-95"
                >
                  O'RTA
                </button>
                <button
                  onClick={() => startPvE('hard')}
                  className="w-full py-3 px-6 bg-red-500/10 border-2 border-red-500 text-red-500 rounded-xl font-bold text-lg hover:bg-red-500 hover:text-slate-950 transition-all active:scale-95"
                >
                  QIYIN
                </button>
                <button
                  onClick={() => setShowDifficultySelect(false)}
                  className="w-full py-2 text-slate-400 hover:text-white transition-colors text-sm uppercase font-bold"
                >
                  ORQAGA
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center p-4 md:p-8 overflow-y-auto">
      <div className="w-full max-w-6xl flex flex-col lg:flex-row gap-8 items-center lg:items-start">
        
        {/* Left Panel: Captured by Black (White's lost pieces) */}
        <div className="hidden lg:flex flex-col gap-4 w-24 pt-16">
          <div className="bg-slate-900/50 p-3 rounded-xl border border-slate-800 text-center">
            <span className="text-[10px] text-slate-500 font-bold uppercase block mb-2">QORALAR OLDI</span>
            <div className="flex flex-wrap gap-1 justify-center">
              {capturedPieces.white.map((p, i) => (
                <img key={i} src={PIECE_IMAGES[p]} className="w-6 h-6 opacity-80" alt="" />
              ))}
            </div>
          </div>
        </div>

        {/* Board Section */}
        <div className="flex flex-col items-center w-full max-w-[600px]">
          <div className="w-full flex justify-between items-center mb-4 px-2">
            <div className="flex flex-col">
              <h2 className="text-cyan-400 font-bold tracking-wider flex items-center gap-2">
                <div className={`w-3 h-3 rounded-full ${game.turn() === 'w' ? 'bg-white' : 'bg-slate-500'} shadow-[0_0_8px_currentColor]`} />
                {game.turn() === 'w' ? 'OQLAR' : 'QORALAR'} YURISHI
              </h2>
              {mode === 'pve' && (
                <span className={`text-[10px] font-bold uppercase tracking-widest ${
                  difficulty === 'easy' ? 'text-emerald-500' : difficulty === 'medium' ? 'text-amber-500' : 'text-red-500'
                }`}>
                  BOT: {difficulty === 'easy' ? 'BOSHLANG\'ICH' : difficulty === 'medium' ? 'O\'RTA' : 'QIYIN'}
                </span>
              )}
            </div>
            <button onClick={toggleFullScreen} className="p-2 text-cyan-400 hover:bg-cyan-400/10 rounded-lg transition-colors">
              <Maximize2 size={20} />
            </button>
          </div>

          <div className="relative p-1 bg-slate-800 rounded-lg shadow-2xl border-2 border-slate-700 w-full">
            <div className="grid grid-cols-8 grid-rows-8 w-full border-2 border-slate-900">
              {renderBoard()}
            </div>
            
            {isAiThinking && (
              <div className="absolute inset-0 bg-black/20 backdrop-blur-[1px] flex items-center justify-center z-50">
                <div className="bg-slate-900/90 px-6 py-3 rounded-full border border-cyan-400/50 flex items-center gap-3 shadow-xl">
                  <div className="w-4 h-4 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin" />
                  <span className="text-cyan-400 font-mono text-sm tracking-widest">AI O'YLAMOQDA...</span>
                </div>
              </div>
            )}
          </div>

          {/* Mobile Captured Pieces */}
          <div className="lg:hidden w-full mt-4 flex justify-between gap-4">
            <div className="flex-1 bg-slate-900/50 p-2 rounded-lg border border-slate-800">
              <span className="text-[8px] text-slate-500 font-bold block mb-1">QORALAR OLDI</span>
              <div className="flex flex-wrap gap-1">
                {capturedPieces.white.map((p, i) => (
                  <img key={i} src={PIECE_IMAGES[p]} className="w-5 h-5" alt="" />
                ))}
              </div>
            </div>
            <div className="flex-1 bg-slate-900/50 p-2 rounded-lg border border-slate-800">
              <span className="text-[8px] text-slate-500 font-bold block mb-1">OQLAR OLDI</span>
              <div className="flex flex-wrap gap-1">
                {capturedPieces.black.map((p, i) => (
                  <img key={i} src={PIECE_IMAGES[p]} className="w-5 h-5" alt="" />
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Right Panel: History & Captured by White */}
        <div className="w-full lg:w-[350px] flex flex-col gap-4">
          {/* Captured by White (Black's lost pieces) */}
          <div className="hidden lg:block bg-slate-900/50 p-3 rounded-xl border border-slate-800 text-center">
            <span className="text-[10px] text-slate-500 font-bold uppercase block mb-2">OQLAR OLDI</span>
            <div className="flex flex-wrap gap-1 justify-center">
              {capturedPieces.black.map((p, i) => (
                <img key={i} src={PIECE_IMAGES[p]} className="w-6 h-6 opacity-80" alt="" />
              ))}
            </div>
          </div>

          <div className="bg-slate-900 p-6 rounded-2xl border-2 border-cyan-400/30 shadow-xl">
            <div className="text-center mb-6">
              <h3 className="text-2xl font-black text-cyan-400 tracking-tighter mb-1">
                {game.isCheckmate() ? 'MOT!' : game.isDraw() ? 'DURANG' : 'STATUS'}
              </h3>
              <p className="text-slate-400 text-sm font-mono">
                {game.isGameOver() ? 'O\'yin tugadi' : `${game.turn() === 'w' ? 'Oqlar' : 'Qoralar'} faol`}
              </p>
            </div>

            <div 
              ref={historyRef}
              className="h-48 bg-slate-950 rounded-xl border border-slate-800 p-4 overflow-y-auto mb-6 font-mono text-sm scroll-smooth"
            >
              <div className="grid grid-cols-3 gap-2 text-slate-500 border-bottom border-slate-800 pb-2 mb-2">
                <span>#</span>
                <span>OQ</span>
                <span>QORA</span>
              </div>
              {Array.from({ length: Math.ceil(history.length / 2) }).map((_, i) => (
                <div key={i} className="grid grid-cols-3 gap-2 py-1 border-b border-slate-900/50">
                  <span className="text-slate-600">{i + 1}</span>
                  <span className="text-slate-200">{history[i * 2]}</span>
                  <span className="text-slate-200">{history[i * 2 + 1] || ''}</span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3">
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={undoMove}
                  disabled={history.length === 0 || isAiThinking}
                  className="flex items-center justify-center gap-2 py-3 bg-slate-800 text-cyan-400 border border-cyan-400/30 rounded-xl font-bold hover:bg-slate-700 transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <RotateCcw size={18} className="scale-x-[-1]" />
                  ORQAGA
                </button>
                <button
                  onClick={resetGame}
                  className="flex items-center justify-center gap-2 py-3 bg-cyan-400 text-slate-950 rounded-xl font-bold hover:bg-cyan-300 transition-all active:scale-95"
                >
                  <RotateCcw size={18} />
                  YANGI
                </button>
              </div>
              
              <button
                onClick={() => {
                  setMode(null);
                  setShowDifficultySelect(false);
                }}
                className="flex items-center justify-center gap-2 py-3 bg-slate-800 text-cyan-400 border border-cyan-400/30 rounded-xl font-bold hover:bg-slate-700 transition-all active:scale-95"
              >
                <Menu size={18} />
                MENYUGA QAYTISH
              </button>
            </div>
          </div>

          <div className="bg-slate-900/50 p-4 rounded-xl border border-slate-800 text-center">
            <p className="text-[10px] text-slate-500 uppercase tracking-[0.2em]">
              Cyber Chess Engine v1.3 • {difficulty.toUpperCase()} AI
            </p>
          </div>
        </div>
      </div>

      {/* Game Over Overlay */}
      <AnimatePresence>
        {game.isGameOver() && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-6"
          >
            <motion.div
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              className="bg-slate-900 p-10 rounded-3xl border-4 border-cyan-400 shadow-2xl text-center max-w-sm w-full"
            >
              <Trophy className="w-20 h-20 text-yellow-400 mx-auto mb-6 drop-shadow-[0_0_15px_rgba(250,204,21,0.5)]" />
              <h2 className="text-4xl font-black text-white mb-2 tracking-tighter">O'YIN TUGADI!</h2>
              <p className="text-cyan-400 font-bold mb-8 uppercase tracking-widest">
                {game.isCheckmate() 
                  ? (game.turn() === 'w' ? 'QORALAR G\'ALABA QOZONDI!' : 'OQLAR G\'ALABA QOZONDI!')
                  : 'DURANG!'}
              </p>
              <div className="space-y-3">
                <button
                  onClick={resetGame}
                  className="w-full py-4 bg-cyan-400 text-slate-950 rounded-xl font-bold text-lg hover:bg-cyan-300 transition-all active:scale-95"
                >
                  YANGI O'YIN
                </button>
                <button
                  onClick={() => setMode(null)}
                  className="w-full py-3 text-slate-400 hover:text-white transition-colors font-bold uppercase tracking-widest text-sm"
                >
                  ASOSIY MENYU
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

