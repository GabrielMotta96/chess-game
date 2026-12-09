'use strict';

/* =====================================================================
   CHESS — rules engine + user interface
   Board: array of 64 squares. Index 0 = a8, 7 = h8, 56 = a1, 63 = h1.
   Pieces: uppercase letters = white (PNBRQK), lowercase = black.
   ===================================================================== */

// ---------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------
const GLYPHS = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const VS15 = '︎'; // forces text rendering (prevents emoji)
const FILES = 'abcdefgh';

const KNIGHT_OFFS = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const KING_OFFS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const QUEEN_DIRS = ROOK_DIRS.concat(BISHOP_DIRS);

// Castling rights as bits: 1 = K (white kingside), 2 = Q, 4 = k, 8 = q
const CASTLE_MASK = new Array(64).fill(15);
CASTLE_MASK[60] = 12; // e1
CASTLE_MASK[63] = 14; // h1
CASTLE_MASK[56] = 13; // a1
CASTLE_MASK[4] = 3;   // e8
CASTLE_MASK[7] = 11;  // h8
CASTLE_MASK[0] = 7;   // a8

const LOWER = { P: 'p', N: 'n', B: 'b', R: 'r', Q: 'q', K: 'k', p: 'p', n: 'n', b: 'b', r: 'r', q: 'q', k: 'k' };

const pieceColor = p => (p ? (p === LOWER[p] ? 'b' : 'w') : null);
const opp = c => (c === 'w' ? 'b' : 'w');
const sqName = i => FILES[i & 7] + (8 - (i >> 3));

// ---------------------------------------------------------------------
// State
// ---------------------------------------------------------------------
function createInitialState() {
  const rows = ['rnbqkbnr', 'pppppppp', '8', '8', '8', '8', 'PPPPPPPP', 'RNBQKBNR'];
  const board = [];
  for (const row of rows) {
    if (row === '8') for (let i = 0; i < 8; i++) board.push(null);
    else for (const ch of row) board.push(ch);
  }
  return { board, turn: 'w', castling: 15, ep: -1, halfmove: 0, fullmove: 1, kings: { w: 60, b: 4 } };
}

function cloneState(s) {
  return {
    board: s.board.slice(), turn: s.turn, castling: s.castling, ep: s.ep,
    halfmove: s.halfmove, fullmove: s.fullmove, kings: { w: s.kings.w, b: s.kings.b },
  };
}

// ---------------------------------------------------------------------
// Attacks
// ---------------------------------------------------------------------
function isSquareAttacked(b, sq, by) {
  const r = sq >> 3, c = sq & 7;
  const W = by === 'w';
  const P = W ? 'P' : 'p', N = W ? 'N' : 'n', B = W ? 'B' : 'b';
  const R = W ? 'R' : 'r', Q = W ? 'Q' : 'q', K = W ? 'K' : 'k';

  // Pawns (a white pawn attacks "upward", so it would sit one rank below)
  const pr = r + (W ? 1 : -1);
  if (pr >= 0 && pr < 8) {
    if (c > 0 && b[pr * 8 + c - 1] === P) return true;
    if (c < 7 && b[pr * 8 + c + 1] === P) return true;
  }
  // Knights
  for (const [dr, dc] of KNIGHT_OFFS) {
    const rr = r + dr, cc = c + dc;
    if (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && b[rr * 8 + cc] === N) return true;
  }
  // King
  for (const [dr, dc] of KING_OFFS) {
    const rr = r + dr, cc = c + dc;
    if (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && b[rr * 8 + cc] === K) return true;
  }
  // Rooks / Queen (ranks and files)
  for (const [dr, dc] of ROOK_DIRS) {
    let rr = r + dr, cc = c + dc;
    while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
      const p = b[rr * 8 + cc];
      if (p) { if (p === R || p === Q) return true; break; }
      rr += dr; cc += dc;
    }
  }
  // Bishops / Queen (diagonals)
  for (const [dr, dc] of BISHOP_DIRS) {
    let rr = r + dr, cc = c + dc;
    while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
      const p = b[rr * 8 + cc];
      if (p) { if (p === B || p === Q) return true; break; }
      rr += dr; cc += dc;
    }
  }
  return false;
}

function inCheck(s, color) {
  return isSquareAttacked(s.board, s.kings[color], opp(color));
}

// ---------------------------------------------------------------------
// Move generation
// Move: { from, to, piece, captured, promo, flag }
// flag: null | 'double' | 'ep' | 'castleK' | 'castleQ'
// ---------------------------------------------------------------------
function mv(from, to, piece, captured = null, promo = null, flag = null) {
  return { from, to, piece, captured, promo, flag };
}

function genPawn(s, i, p, us, moves, capOnly) {
  const b = s.board, r = i >> 3, c = i & 7;
  const dir = us === 'w' ? -1 : 1, startRow = us === 'w' ? 6 : 1, lastRow = us === 'w' ? 0 : 7;
  const r1 = r + dir;
  if (r1 < 0 || r1 > 7) return;

  const push = (to, captured) => {
    if ((to >> 3) === lastRow) {
      for (const t of 'qrbn') moves.push(mv(i, to, p, captured, us === 'w' ? t.toUpperCase() : t));
    } else moves.push(mv(i, to, p, captured));
  };

  const f1 = r1 * 8 + c;
  if (!b[f1] && (!capOnly || r1 === lastRow)) {
    push(f1, null);
    if (!capOnly && r === startRow) {
      const f2 = (r + 2 * dir) * 8 + c;
      if (!b[f2]) moves.push(mv(i, f2, p, null, null, 'double'));
    }
  }
  for (const dc of [-1, 1]) {
    const cc = c + dc;
    if (cc < 0 || cc > 7) continue;
    const to = r1 * 8 + cc, tp = b[to];
    if (tp && pieceColor(tp) !== us) push(to, tp);
    else if (to === s.ep) moves.push(mv(i, to, p, us === 'w' ? 'p' : 'P', null, 'ep'));
  }
}

function genSteps(s, i, p, us, offs, moves, capOnly) {
  const b = s.board, r = i >> 3, c = i & 7;
  for (const [dr, dc] of offs) {
    const rr = r + dr, cc = c + dc;
    if (rr < 0 || rr > 7 || cc < 0 || cc > 7) continue;
    const to = rr * 8 + cc, tp = b[to];
    if (!tp) { if (!capOnly) moves.push(mv(i, to, p)); }
    else if (pieceColor(tp) !== us) moves.push(mv(i, to, p, tp));
  }
}

function genSlides(s, i, p, us, dirs, moves, capOnly) {
  const b = s.board, r = i >> 3, c = i & 7;
  for (const [dr, dc] of dirs) {
    let rr = r + dr, cc = c + dc;
    while (rr >= 0 && rr < 8 && cc >= 0 && cc < 8) {
      const to = rr * 8 + cc, tp = b[to];
      if (!tp) { if (!capOnly) moves.push(mv(i, to, p)); }
      else { if (pieceColor(tp) !== us) moves.push(mv(i, to, p, tp)); break; }
      rr += dr; cc += dc;
    }
  }
}

function genCastling(s, us, moves) {
  const b = s.board, them = opp(us);
  const base = us === 'w' ? 56 : 0;
  const K = base + 4;
  const king = us === 'w' ? 'K' : 'k', rook = us === 'w' ? 'R' : 'r';
  const kBit = us === 'w' ? 1 : 4, qBit = us === 'w' ? 2 : 8;
  if (b[K] !== king) return;

  // Kingside castling: f and g squares empty; the king may not be in, pass through or land in check
  if ((s.castling & kBit) && b[base + 7] === rook && !b[K + 1] && !b[K + 2] &&
      !isSquareAttacked(b, K, them) && !isSquareAttacked(b, K + 1, them) && !isSquareAttacked(b, K + 2, them)) {
    moves.push(mv(K, K + 2, king, null, null, 'castleK'));
  }
  // Queenside castling: b, c and d squares empty
  if ((s.castling & qBit) && b[base] === rook && !b[K - 1] && !b[K - 2] && !b[K - 3] &&
      !isSquareAttacked(b, K, them) && !isSquareAttacked(b, K - 1, them) && !isSquareAttacked(b, K - 2, them)) {
    moves.push(mv(K, K - 2, king, null, null, 'castleQ'));
  }
}

function generatePseudoMoves(s, capOnly = false) {
  const b = s.board, us = s.turn, moves = [];
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (!p || pieceColor(p) !== us) continue;
    switch (LOWER[p]) {
      case 'p': genPawn(s, i, p, us, moves, capOnly); break;
      case 'n': genSteps(s, i, p, us, KNIGHT_OFFS, moves, capOnly); break;
      case 'b': genSlides(s, i, p, us, BISHOP_DIRS, moves, capOnly); break;
      case 'r': genSlides(s, i, p, us, ROOK_DIRS, moves, capOnly); break;
      case 'q': genSlides(s, i, p, us, QUEEN_DIRS, moves, capOnly); break;
      case 'k':
        genSteps(s, i, p, us, KING_OFFS, moves, capOnly);
        if (!capOnly) genCastling(s, us, moves);
        break;
    }
  }
  return moves;
}

// ---------------------------------------------------------------------
// Make / unmake move (in place)
// ---------------------------------------------------------------------
function makeMove(s, m) {
  const b = s.board, us = s.turn;
  const undo = { castling: s.castling, ep: s.ep, halfmove: s.halfmove, fullmove: s.fullmove };

  b[m.to] = m.promo || m.piece;
  b[m.from] = null;

  if (m.flag === 'ep') b[m.to + (us === 'w' ? 8 : -8)] = null;
  else if (m.flag === 'castleK') { b[m.to - 1] = b[m.to + 1]; b[m.to + 1] = null; }
  else if (m.flag === 'castleQ') { b[m.to + 1] = b[m.to - 2]; b[m.to - 2] = null; }

  if (LOWER[m.piece] === 'k') s.kings[us] = m.to;

  s.castling &= CASTLE_MASK[m.from] & CASTLE_MASK[m.to];
  s.ep = m.flag === 'double' ? (m.from + m.to) >> 1 : -1;
  s.halfmove = (LOWER[m.piece] === 'p' || m.captured) ? 0 : s.halfmove + 1;
  if (us === 'b') s.fullmove++;
  s.turn = opp(us);
  return undo;
}

function unmakeMove(s, m, u) {
  const b = s.board;
  s.turn = opp(s.turn);
  const us = s.turn;

  b[m.from] = m.piece;
  if (m.flag === 'ep') {
    b[m.to] = null;
    b[m.to + (us === 'w' ? 8 : -8)] = m.captured;
  } else {
    b[m.to] = m.captured;
  }
  if (m.flag === 'castleK') { b[m.to + 1] = b[m.to - 1]; b[m.to - 1] = null; }
  else if (m.flag === 'castleQ') { b[m.to - 2] = b[m.to + 1]; b[m.to + 1] = null; }

  if (LOWER[m.piece] === 'k') s.kings[us] = m.from;

  s.castling = u.castling; s.ep = u.ep; s.halfmove = u.halfmove; s.fullmove = u.fullmove;
}

function generateLegalMoves(s) {
  const us = s.turn, res = [];
  for (const m of generatePseudoMoves(s)) {
    const u = makeMove(s, m);
    if (!inCheck(s, us)) res.push(m);
    unmakeMove(s, m, u);
  }
  return res;
}

// ---------------------------------------------------------------------
// Draws and notation
// ---------------------------------------------------------------------
function insufficientMaterial(b) {
  const pieces = [];
  for (let i = 0; i < 64; i++) if (b[i] && LOWER[b[i]] !== 'k') pieces.push({ t: LOWER[b[i]], i });
  if (pieces.length === 0) return true;                                        // K x K
  if (pieces.length === 1 && (pieces[0].t === 'n' || pieces[0].t === 'b')) return true; // K+N/B x K
  if (pieces.every(x => x.t === 'b')) {                                        // only bishops on same-colored squares
    const colors = new Set(pieces.map(x => ((x.i >> 3) + (x.i & 7)) % 2));
    if (colors.size === 1) return true;
  }
  return false;
}

function moveToSAN(s, m, legal) {
  let san;
  if (m.flag === 'castleK') san = 'O-O';
  else if (m.flag === 'castleQ') san = 'O-O-O';
  else {
    const t = LOWER[m.piece];
    if (t === 'p') {
      san = m.captured ? FILES[m.from & 7] + 'x' + sqName(m.to) : sqName(m.to);
      if (m.promo) san += '=' + m.promo.toUpperCase();
    } else {
      san = t.toUpperCase();
      const amb = legal.filter(o => o.piece === m.piece && o.to === m.to && o.from !== m.from);
      if (amb.length) {
        const sameFile = amb.some(o => (o.from & 7) === (m.from & 7));
        const sameRank = amb.some(o => (o.from >> 3) === (m.from >> 3));
        if (!sameFile) san += FILES[m.from & 7];
        else if (!sameRank) san += String(8 - (m.from >> 3));
        else san += sqName(m.from);
      }
      if (m.captured) san += 'x';
      san += sqName(m.to);
    }
  }
  const u = makeMove(s, m);
  if (inCheck(s, s.turn)) san += generateLegalMoves(s).length ? '+' : '#';
  unmakeMove(s, m, u);
  return san;
}

// =====================================================================
// ARTIFICIAL INTELLIGENCE
// =====================================================================
const SIMPLE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/*
  Five difficulty levels:
   1 Beginner — almost random moves (sometimes grabs a capture).
   2 Easy     — looks 1 move ahead, with lots of "noise" (blunders often).
   3 Medium   — 2 moves + capture search (quiescence), a little noise.
   4 Hard     — 3 moves + quiescence, no noise.
   5 Master   — iterative deepening up to 5 moves (with a time limit).
*/
const LEVELS = {
  1: { name: 'Beginner', depth: 0 },
  2: { name: 'Easy', depth: 1, quiesce: false, noise: 90, time: 1500 },
  3: { name: 'Medium', depth: 2, quiesce: true, noise: 25, time: 2500 },
  4: { name: 'Hard', depth: 3, quiesce: true, noise: 0, time: 4000 },
  5: { name: 'Master', depth: 5, quiesce: true, noise: 0, time: 6000 },
};

const VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };

// Piece-square tables (from White's point of view; index 0 = a8)
const PST = {
  p: [
     0,  0,  0,  0,  0,  0,  0,  0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
     5,  5, 10, 25, 25, 10,  5,  5,
     0,  0,  0, 20, 20,  0,  0,  0,
     5, -5,-10,  0,  0,-10, -5,  5,
     5, 10, 10,-20,-20, 10, 10,  5,
     0,  0,  0,  0,  0,  0,  0,  0],
  n: [
   -50,-40,-30,-30,-30,-30,-40,-50,
   -40,-20,  0,  0,  0,  0,-20,-40,
   -30,  0, 10, 15, 15, 10,  0,-30,
   -30,  5, 15, 20, 20, 15,  5,-30,
   -30,  0, 15, 20, 20, 15,  0,-30,
   -30,  5, 10, 15, 15, 10,  5,-30,
   -40,-20,  0,  5,  5,  0,-20,-40,
   -50,-40,-30,-30,-30,-30,-40,-50],
  b: [
   -20,-10,-10,-10,-10,-10,-10,-20,
   -10,  0,  0,  0,  0,  0,  0,-10,
   -10,  0,  5, 10, 10,  5,  0,-10,
   -10,  5,  5, 10, 10,  5,  5,-10,
   -10,  0, 10, 10, 10, 10,  0,-10,
   -10, 10, 10, 10, 10, 10, 10,-10,
   -10,  5,  0,  0,  0,  0,  5,-10,
   -20,-10,-10,-10,-10,-10,-10,-20],
  r: [
     0,  0,  0,  0,  0,  0,  0,  0,
     5, 10, 10, 10, 10, 10, 10,  5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
     0,  0,  0,  5,  5,  0,  0,  0],
  q: [
   -20,-10,-10, -5, -5,-10,-10,-20,
   -10,  0,  0,  0,  0,  0,  0,-10,
   -10,  0,  5,  5,  5,  5,  0,-10,
    -5,  0,  5,  5,  5,  5,  0, -5,
     0,  0,  5,  5,  5,  5,  0, -5,
   -10,  5,  5,  5,  5,  5,  0,-10,
   -10,  0,  5,  0,  0,  0,  0,-10,
   -20,-10,-10, -5, -5,-10,-10,-20],
};
const KING_MID = [
   -30,-40,-40,-50,-50,-40,-40,-30,
   -30,-40,-40,-50,-50,-40,-40,-30,
   -30,-40,-40,-50,-50,-40,-40,-30,
   -30,-40,-40,-50,-50,-40,-40,-30,
   -20,-30,-30,-40,-40,-30,-30,-20,
   -10,-20,-20,-20,-20,-20,-20,-10,
    20, 20,  0,  0,  0,  0, 20, 20,
    20, 30, 10,  0,  0, 10, 30, 20];
const KING_END = [
   -50,-40,-30,-20,-20,-30,-40,-50,
   -30,-20,-10,  0,  0,-10,-20,-30,
   -30,-10, 20, 30, 30, 20,-10,-30,
   -30,-10, 30, 40, 40, 30,-10,-30,
   -30,-10, 30, 40, 40, 30,-10,-30,
   -30,-10, 20, 30, 30, 20,-10,-30,
   -30,-30,  0,  0,  0,  0,-30,-30,
   -50,-30,-30,-30,-30,-30,-30,-50];

// Static evaluation, returned from the side to move's point of view.
function evaluate(s) {
  const b = s.board;
  let npm = 0, matW = 0, matB = 0, bishopsW = 0, bishopsB = 0;
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (!p) continue;
    const t = LOWER[p], v = VAL[t];
    if (p !== t) { matW += v; if (t === 'b') bishopsW++; } else { matB += v; if (t === 'b') bishopsB++; }
    if (t !== 'p') npm += v;
  }
  const endgame = npm <= 1300;
  let score = matW - matB;

  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (!p) continue;
    const t = LOWER[p], white = p !== t;
    const table = t === 'k' ? (endgame ? KING_END : KING_MID) : PST[t];
    score += white ? table[i] : -table[i ^ 56];
  }
  if (bishopsW >= 2) score += 30;
  if (bishopsB >= 2) score -= 30;

  // Endgame: push the enemy king to the edge and bring our own king closer
  const diff = matW - matB;
  if (endgame && Math.abs(diff) >= 400) {
    const strong = diff > 0 ? 'w' : 'b';
    const wk = s.kings[opp(strong)], sk = s.kings[strong];
    const wr = wk >> 3, wc = wk & 7, sr = sk >> 3, sc = sk & 7;
    const centerDist = Math.max(3 - wr, wr - 4) + Math.max(3 - wc, wc - 4);
    const kingDist = Math.abs(wr - sr) + Math.abs(wc - sc);
    const bonus = centerDist * 10 + (14 - kingDist) * 4;
    score += strong === 'w' ? bonus : -bonus;
  }
  return s.turn === 'w' ? score : -score;
}

// ---------- Search (negamax with alpha-beta pruning) ----------
const MATE = 100000, INF = 1e9;
const TIMEOUT = { timeout: true };
const search = { nodes: 0, deadline: 0, quiesce: true, killers: [] };

function orderMoves(moves, ply, pvMove) {
  const killers = search.killers[ply] || [];
  for (const m of moves) {
    let sc = 0;
    if (pvMove && m.from === pvMove.from && m.to === pvMove.to && m.promo === pvMove.promo) sc = 1e6;
    else if (m.captured) sc = 10000 + VAL[LOWER[m.captured]] * 10 - VAL[LOWER[m.piece]];
    else if (m.promo) sc = 9000 + VAL[LOWER[m.promo]];
    else {
      const key = m.from * 64 + m.to;
      if (key === killers[0]) sc = 8000; else if (key === killers[1]) sc = 7000;
    }
    m.order = sc;
  }
  moves.sort((a, b) => b.order - a.order);
}

function tick() {
  if ((++search.nodes & 1023) === 0 && Date.now() > search.deadline) throw TIMEOUT;
}

function quiesce(s, alpha, beta, ply) {
  tick();
  const stand = evaluate(s);
  if (stand >= beta) return beta;
  if (stand > alpha) alpha = stand;
  if (ply > 40) return stand;

  const moves = generatePseudoMoves(s, true);
  orderMoves(moves, ply, null);
  for (const m of moves) {
    const u = makeMove(s, m);
    if (inCheck(s, opp(s.turn))) { unmakeMove(s, m, u); continue; }
    const sc = -quiesce(s, -beta, -alpha, ply + 1);
    unmakeMove(s, m, u);
    if (sc >= beta) return beta;
    if (sc > alpha) alpha = sc;
  }
  return alpha;
}

function negamax(s, depth, alpha, beta, ply) {
  tick();
  if (s.halfmove >= 100) return 0;
  const checked = inCheck(s, s.turn);
  if (checked && ply < 12) depth++; // check extension
  if (depth <= 0) return search.quiesce ? quiesce(s, alpha, beta, ply) : evaluate(s);

  const moves = generatePseudoMoves(s);
  orderMoves(moves, ply, null);
  let legal = 0, best = -INF;
  for (const m of moves) {
    const u = makeMove(s, m);
    if (inCheck(s, opp(s.turn))) { unmakeMove(s, m, u); continue; }
    legal++;
    const sc = -negamax(s, depth - 1, -beta, -alpha, ply + 1);
    unmakeMove(s, m, u);
    if (sc > best) best = sc;
    if (sc > alpha) alpha = sc;
    if (alpha >= beta) {
      if (!m.captured) {
        const k = search.killers[ply] || (search.killers[ply] = []);
        const key = m.from * 64 + m.to;
        if (k[0] !== key) { k[1] = k[0]; k[0] = key; }
      }
      break;
    }
  }
  if (legal === 0) return checked ? -MATE + ply : 0; // checkmate or stalemate
  return best;
}

function searchBestMove(s, cfg) {
  const rootMoves = generateLegalMoves(s);
  if (rootMoves.length <= 1) return rootMoves[0] || null;

  search.nodes = 0;
  search.deadline = Date.now() + cfg.time;
  search.quiesce = cfg.quiesce;
  search.killers = [];

  let bestMove = null;
  for (let d = 1; d <= cfg.depth; d++) {
    orderMoves(rootMoves, 0, bestMove);
    let alpha = -INF, iterBest = null, iterScore = -INF;
    try {
      for (const m of rootMoves) {
        const u = makeMove(s, m);
        let sc;
        // With noise, each root move needs an exact score (full window);
        // otherwise the noise would be added to a mere alpha-beta bound.
        const a = cfg.noise ? -INF : alpha;
        try { sc = -negamax(s, d - 1, -INF, -a, 1); }
        finally { unmakeMove(s, m, u); }
        if (cfg.noise) sc += (Math.random() * 2 - 1) * cfg.noise;
        if (sc > iterScore) { iterScore = sc; iterBest = m; }
        if (sc > alpha) alpha = sc;
      }
    } catch (e) {
      if (e !== TIMEOUT) throw e;
      // Time is up: the previous best move is always searched first,
      // so the best move of the partial iteration is at least as good.
      if (iterBest) bestMove = iterBest;
      break;
    }
    bestMove = iterBest;
    if (iterScore > MATE - 1000) break; // mate found
  }
  return bestMove || rootMoves[0];
}

function chooseAIMove(state, level = 3) {
  const cfg = LEVELS[level] || LEVELS[3];
  const moves = generateLegalMoves(state);
  if (!moves.length) return null;

  if (cfg.depth === 0) {
    // Beginner: random, but sometimes takes a capture
    const captures = moves.filter(m => m.captured)
      .sort((a, b) => VAL[LOWER[b.captured]] - VAL[LOWER[a.captured]]);
    if (captures.length && Math.random() < 0.35) return captures[0];
    return moves[Math.floor(Math.random() * moves.length)];
  }
  return searchBestMove(state, cfg);
}

// =====================================================================
// INTERFACE
// =====================================================================
const $ = id => document.getElementById(id);
const els = {
  board: $('board'), status: $('status'),
  historyBody: $('historyBody'), historyList: $('historyList'),
  restart: $('restartBtn'), undo: $('undoBtn'), flip: $('flipBtn'), color: $('colorSelect'), level: $('levelSelect'),
  topName: $('topName'), bottomName: $('bottomName'), topDot: $('topDot'), bottomDot: $('bottomDot'),
  topCaptured: $('topCaptured'), bottomCaptured: $('bottomCaptured'), topBar: $('topBar'), bottomBar: $('bottomBar'),
  promoModal: $('promoModal'), promoChoices: $('promoChoices'),
  overModal: $('overModal'), overTitle: $('overTitle'), overMessage: $('overMessage'),
  overNewGame: $('overNewGame'), overClose: $('overClose'),
};

const game = {
  state: null, legal: [], history: [], keys: [],
  playerColor: 'w', flipped: false, selected: null, level: 3,
  over: false, result: null, aiThinking: false, aiToken: 0,
};

const COLOR_NAME = { w: 'White', b: 'Black' };

function positionKey(s, legal) {
  const ep = legal.some(m => m.flag === 'ep') ? s.ep : -1;
  return s.board.map(p => p || '.').join('') + s.turn + s.castling + ep;
}

function showModal(el) { el.classList.remove('hidden'); }
function hideModal(el) { el.classList.add('hidden'); }

// ---------- Game flow ----------
function newGame() {
  game.aiToken++;
  game.playerColor = els.color.value;
  game.flipped = game.playerColor === 'b';
  game.state = createInitialState();
  game.legal = generateLegalMoves(game.state);
  game.history = [];
  game.keys = [positionKey(game.state, game.legal)];
  game.selected = null;
  game.over = false;
  game.result = null;
  game.aiThinking = false;
  hideModal(els.overModal);
  hideModal(els.promoModal);
  render();
  maybeAITurn();
}

function maybeAITurn() {
  if (game.over || game.state.turn === game.playerColor) return;
  game.aiThinking = true;
  render();
  const token = game.aiToken;
  // short delay so the UI can repaint before the search starts
  setTimeout(() => {
    if (token !== game.aiToken) return;
    const choice = chooseAIMove(cloneState(game.state), game.level);
    if (token !== game.aiToken) return;
    game.aiThinking = false;
    const move = choice && game.legal.find(m => m.from === choice.from && m.to === choice.to && m.promo === choice.promo);
    if (move) applyMove(move);
    else render();
  }, 350);
}

function applyMove(m) {
  const s = game.state;
  const san = moveToSAN(s, m, game.legal);
  const undo = makeMove(s, m);
  game.history.push({ move: m, undo, san });
  game.legal = generateLegalMoves(s);
  game.keys.push(positionKey(s, game.legal));
  game.selected = null;
  checkGameOver();
  render();
  if (game.over) setTimeout(showGameOver, 500);
  else maybeAITurn();
}

function checkGameOver() {
  const s = game.state;
  const draw = text => { game.over = true; game.result = { title: 'Draw', text, score: '½–½' }; };

  if (game.legal.length === 0) {
    if (inCheck(s, s.turn)) {
      const winner = opp(s.turn);
      game.over = true;
      game.result = {
        title: 'Checkmate!',
        text: winner === game.playerColor
          ? 'Congratulations, you won the game! 🏆'
          : 'The computer won this time. Try again!',
        score: winner === 'w' ? '1–0' : '0–1',
      };
    } else {
      draw('Stalemate: the side to move has no legal moves and is not in check.');
    }
  } else if (s.halfmove >= 100) {
    draw('Fifty-move rule: 50 moves without a capture or a pawn move.');
  } else if (insufficientMaterial(s.board)) {
    draw('Insufficient material to deliver checkmate.');
  } else {
    const last = game.keys[game.keys.length - 1];
    if (game.keys.filter(k => k === last).length >= 3) draw('Threefold repetition of the same position.');
  }
}

function showGameOver() {
  if (!game.over) return;
  els.overTitle.textContent = game.result.title;
  els.overMessage.textContent = game.result.text;
  showModal(els.overModal);
}

function undoMove() {
  if (game.aiThinking || game.history.length === 0) return;
  game.aiToken++;
  const undoOne = () => {
    const h = game.history.pop();
    unmakeMove(game.state, h.move, h.undo);
    game.keys.pop();
  };
  undoOne();
  while (game.history.length && game.state.turn !== game.playerColor) undoOne();
  game.over = false;
  game.result = null;
  game.selected = null;
  game.legal = generateLegalMoves(game.state);
  hideModal(els.overModal);
  render();
  maybeAITurn();
}

// ---------- Board interaction ----------
function onBoardClick(e) {
  const sqEl = e.target.closest('.square');
  if (!sqEl) return;
  const i = Number(sqEl.dataset.index);
  const s = game.state;
  if (game.over || game.aiThinking || s.turn !== game.playerColor) return;

  if (game.selected !== null) {
    const cands = game.legal.filter(m => m.from === game.selected && m.to === i);
    if (cands.length) {
      if (cands[0].promo) {
        askPromotion(game.playerColor, t => applyMove(cands.find(m => LOWER[m.promo] === t)));
      } else {
        applyMove(cands[0]);
      }
      return;
    }
  }
  const p = s.board[i];
  game.selected = (p && pieceColor(p) === game.playerColor && game.selected !== i) ? i : null;
  renderBoard();
}

function askPromotion(color, callback) {
  els.promoChoices.innerHTML = '';
  for (const t of 'qrbn') {
    const btn = document.createElement('button');
    btn.className = 'promo-btn';
    btn.innerHTML = `<span class="piece ${color === 'w' ? 'white' : 'black'}">${GLYPHS[t]}${VS15}</span>`;
    btn.addEventListener('click', () => { hideModal(els.promoModal); callback(t); });
    els.promoChoices.appendChild(btn);
  }
  showModal(els.promoModal);
}

// ---------- Rendering ----------
function render() {
  renderBoard();
  renderPlayers();
  renderStatus();
  renderHistory();
  els.undo.disabled = game.aiThinking || game.history.length === 0;
}

function renderBoard() {
  const s = game.state, el = els.board;
  el.innerHTML = '';
  const targets = new Map();
  if (game.selected !== null) for (const m of game.legal) if (m.from === game.selected) targets.set(m.to, m);
  const checkSq = inCheck(s, s.turn) ? s.kings[s.turn] : -1;
  const lastMove = game.history.length ? game.history[game.history.length - 1].move : null;
  const playerTurn = !game.over && !game.aiThinking && s.turn === game.playerColor;

  for (let v = 0; v < 64; v++) {
    const i = game.flipped ? 63 - v : v;
    const r = i >> 3, c = i & 7;
    const sq = document.createElement('div');
    sq.className = 'square ' + ((r + c) % 2 === 0 ? 'light' : 'dark');
    sq.dataset.index = i;

    if (lastMove && (i === lastMove.from || i === lastMove.to)) sq.classList.add('last');
    if (i === game.selected) sq.classList.add('selected');
    if (i === checkSq) sq.classList.add('check');
    if (targets.has(i)) sq.classList.add(targets.get(i).captured ? 'capture' : 'target');

    const p = s.board[i];
    if (p) {
      const span = document.createElement('span');
      span.className = 'piece ' + (pieceColor(p) === 'w' ? 'white' : 'black');
      span.textContent = GLYPHS[LOWER[p]] + VS15;
      sq.appendChild(span);
      if (playerTurn && pieceColor(p) === game.playerColor) sq.classList.add('movable');
    }

    if ((v & 7) === 0) {
      const lab = document.createElement('span');
      lab.className = 'coord rank';
      lab.textContent = 8 - r;
      sq.appendChild(lab);
    }
    if ((v >> 3) === 7) {
      const lab = document.createElement('span');
      lab.className = 'coord file';
      lab.textContent = FILES[c];
      sq.appendChild(lab);
    }
    el.appendChild(sq);
  }
}

function playerLabel(color) {
  return color === game.playerColor ? 'You' : `Computer · ${LEVELS[game.level].name}`;
}

function renderPlayers() {
  const bottom = game.flipped ? 'b' : 'w', top = opp(bottom);

  // pieces captured BY each color
  const caps = { w: [], b: [] };
  for (const h of game.history) if (h.move.captured) caps[pieceColor(h.move.piece)].push(LOWER[h.move.captured]);
  let matW = 0, matB = 0;
  for (const p of game.state.board) {
    if (!p) continue;
    if (pieceColor(p) === 'w') matW += SIMPLE_VALUE[LOWER[p]]; else matB += SIMPLE_VALUE[LOWER[p]];
  }
  const adv = { w: matW - matB, b: matB - matW };
  const order = 'qrbnp';

  const fill = (el, color) => {
    const list = caps[color].slice().sort((a, b) => order.indexOf(a) - order.indexOf(b));
    const cls = color === 'w' ? 'black' : 'white';
    el.innerHTML = list.map(t => `<span class="cap ${cls}">${GLYPHS[t]}${VS15}</span>`).join('') +
      (adv[color] > 0 ? `<span class="adv">+${adv[color]}</span>` : '');
  };

  els.topName.textContent = playerLabel(top);
  els.bottomName.textContent = playerLabel(bottom);
  els.topDot.className = 'player-dot ' + top;
  els.bottomDot.className = 'player-dot ' + bottom;
  fill(els.topCaptured, top);
  fill(els.bottomCaptured, bottom);
  els.topBar.classList.toggle('active', !game.over && game.state.turn === top);
  els.bottomBar.classList.toggle('active', !game.over && game.state.turn === bottom);
}

function renderStatus() {
  const s = game.state, el = els.status;
  el.className = 'status';
  const check = inCheck(s, s.turn);

  if (game.over) {
    el.classList.add('over');
    el.textContent = `${game.result.title} ${game.result.text}`;
  } else if (game.aiThinking) {
    el.classList.add('thinking');
    if (check) el.classList.add('check');
    el.textContent = check ? 'The computer is in check! Thinking…' : 'The computer is thinking…';
  } else if (s.turn === game.playerColor) {
    if (check) { el.classList.add('check'); el.textContent = 'Check! Protect your king.'; }
    else el.textContent = `Your move (${COLOR_NAME[game.playerColor]}).`;
  } else {
    el.textContent = "Computer's move.";
  }
}

function renderHistory() {
  const body = els.historyBody;
  body.innerHTML = '';
  const h = game.history;
  if (!h.length) {
    body.innerHTML = '<tr><td class="empty">No moves yet.</td></tr>';
    return;
  }
  for (let k = 0; k < h.length; k += 2) {
    const tr = document.createElement('tr');
    const cells = [`${k / 2 + 1}.`, h[k].san, h[k + 1] ? h[k + 1].san : ''];
    cells.forEach((txt, idx) => {
      const td = document.createElement('td');
      td.textContent = txt;
      if (idx === 0) td.className = 'num';
      if ((idx === 1 && k === h.length - 1) || (idx === 2 && k + 1 === h.length - 1)) td.classList.add('current');
      tr.appendChild(td);
    });
    body.appendChild(tr);
  }
  if (game.over) {
    const tr = document.createElement('tr');
    tr.className = 'result-row';
    tr.innerHTML = `<td colspan="3">${game.result.score}</td>`;
    body.appendChild(tr);
  }
  els.historyList.scrollTop = els.historyList.scrollHeight;
}

// ---------- Events ----------
els.board.addEventListener('click', onBoardClick);
els.restart.addEventListener('click', newGame);
els.undo.addEventListener('click', undoMove);
els.flip.addEventListener('click', () => { game.flipped = !game.flipped; render(); });
els.color.addEventListener('change', newGame);
els.level.addEventListener('change', () => {
  game.level = Number(els.level.value);
  try { localStorage.setItem('chess-level', els.level.value); } catch (e) { /* ignored */ }
  renderPlayers();
});

// Restore the last chosen level
try {
  const saved = localStorage.getItem('chess-level');
  if (saved && LEVELS[saved]) els.level.value = saved;
} catch (e) { /* ignored */ }
game.level = Number(els.level.value);
els.overNewGame.addEventListener('click', newGame);
els.overClose.addEventListener('click', () => hideModal(els.overModal));
els.promoModal.addEventListener('click', e => { if (e.target === els.promoModal) hideModal(els.promoModal); });

newGame();
