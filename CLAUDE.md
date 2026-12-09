# Chess Game — project guide

A chess game against the computer, written in plain HTML, CSS and JavaScript and run locally in the browser.

## Goals
- A full game against the computer under the official chess rules.
- Five difficulty levels.
- A modern, responsive interface (desktop and mobile).
- Runs by opening `index.html` straight from disk (`file://`): no server, build step, dependencies or internet.

## User preferences (always follow)
- **The project is in English:** UI text, code comments and documentation. The user writes in Portuguese or English; reply in the language of their message.
- Create and edit files **directly in this local folder**. **Do not use Claude Artifacts**: the game must run locally.
- Keep the three files `index.html`, `style.css` and `script.js`. No frameworks, libraries or bundlers.
- Work in stages: a working version first, then the additions.
- After each delivery, explain how to run the game.

## File structure
| File | Contents |
|---|---|
| `index.html` | Layout: player bars, `#board`, side panel (status, `#levelSelect`, `#colorSelect`, buttons, history) and two modals (`#promoModal`, `#overModal`). |
| `style.css` | Dark theme with CSS variables in `:root`. The board size comes from `--board-size`. A breakpoint at `max-width: 900px` stacks the panel below the board. |
| `script.js` | A single file in three sections (see below). |
| `CLAUDE.md` | This guide. |

### Sections of `script.js`
1. **Rules engine.** `createInitialState`, `cloneState`, `isSquareAttacked`, `inCheck`, `generatePseudoMoves` (its `capOnly` parameter serves the quiescence search), `makeMove`/`unmakeMove`, `generateLegalMoves`, `insufficientMaterial`, `moveToSAN`.
2. **AI.** `LEVELS`, `VAL`, the tables `PST`/`KING_MID`/`KING_END`, `evaluate`, `orderMoves`, `quiesce`, `negamax`, `searchBestMove`, `chooseAIMove(state, level)`.
3. **Interface.** The `game` object holds the game state. Main functions: `newGame`, `maybeAITurn`, `applyMove`, `checkGameOver`, `undoMove`, `onBoardClick`, `askPromotion` and the `render*` functions.

## Data model
- **Board:** an array of 64 entries. Index `0 = a8`, `7 = h8`, `56 = a1`, `63 = h1`. Rank row = `i >> 3`, file = `i & 7`.
- **Pieces:** characters. Uppercase is white (`PNBRQK`), lowercase is black and `null` is an empty square. Use the helpers `LOWER[p]`, `pieceColor(p)` and `opp(c)`.
- **State:** `{ board, turn: 'w'|'b', castling, ep, halfmove, fullmove, kings: {w, b} }`.
  - `castling` is a bitmask: `1 = K`, `2 = Q`, `4 = k`, `8 = q`. It is updated with `CASTLE_MASK[from] & CASTLE_MASK[to]`.
  - `ep` is the en passant square, or `-1`.
  - `kings` stores both king squares for fast check tests. `makeMove` and `unmakeMove` keep it current.
- **Move:** `{ from, to, piece, captured, promo, flag }`, where `flag` is `null`, `'double'`, `'ep'`, `'castleK'` or `'castleQ'`. `promo` already carries the color's case (`'Q'` or `'q'`).
- **Piece-square tables:** written from White's point of view. For Black, mirror the index with `i ^ 56`.
- **`evaluate`:** returns the score from the **side to move's** point of view (negamax convention).

## Game rules implemented
- Moves for every piece, including the pawn's double step.
- **Castling:** needs the castling right and empty squares, and the king may not be in, pass through or land in check.
- **En passant** and **promotion**. The player picks the piece in a modal; the AI tries all four.
- **Legality:** generates pseudo-legal moves, plays each one, and discards those that leave the mover's own king in check.
- **End of game:** checkmate and stalemate. Draws covered: the fifty-move rule (`halfmove >= 100`), insufficient material (K v K, K+B/N v K, only bishops on same-colored squares) and threefold repetition.
- **Repetition:** uses `positionKey`. The key includes the en passant square only when a legal en passant capture exists (as FIDE requires).
- The history uses SAN, with disambiguation, `+`, `#`, `=Q` and `O-O`/`O-O-O`.

## Interface features
- **Click to move:** selecting a piece shows dots on free target squares and rings on captures.
- **Highlights:** last move, selected piece and a king in check (red).
- **Status:** your move, check, computer thinking (with a spinner) and game over.
- **Player bars:** show whose turn it is, captured pieces and the material lead (+N).
- **Selectors:** player color (changing it restarts the game) and difficulty level (takes effect immediately and is saved in `localStorage` under the key `chess-level`).
- **Buttons:** Restart, Undo (goes back until it is the player's turn again) and Flip board.
- **History:** a table with auto-scroll, the current move highlighted and the result (`1–0`, `0–1`, `½–½`) at the end.
- **Modals:** promotion and game over (New game / View board).

## Difficulty levels (`LEVELS`)
| Level | Depth | Quiescence | Noise (centipawns) | Time limit |
|---|---|---|---|---|
| 1 Beginner | no search: a random move; 35% of the time it plays the best capture | — | — | — |
| 2 Easy | 1 | no | ±90 | 1.5 s |
| 3 Medium | 2 | yes | ±25 | 2.5 s |
| 4 Hard | 3 | yes | 0 | 4 s |
| 5 Master | up to 5 (iterative deepening) | yes | 0 | 6 s |

**Search:** negamax with alpha-beta pruning, iterative deepening and a check extension (while `ply < 12`). Moves are ordered by: the previous iteration's best move, then MVV-LVA, then promotions, then killer moves. Quiescence only looks at captures and promotions. In the endgame a mop-up bonus pushes the enemy king to the edge so the engine can deliver mate.

## Technical decisions and their reasons
- **No Web Worker:** Chrome blocks workers on `file://` pages. The AI runs on the main thread, after a 350 ms `setTimeout` so the UI repaints first. The time limit and the deadline check every 1024 nodes (`tick`, which throws `TIMEOUT`) keep the wait short.
- **The AI works on a copy of the state** (`cloneState`). If the `TIMEOUT` interrupts the search while moves are still made, the real game state is not corrupted. The returned move is then looked up in `game.legal` by `from`, `to` and `promo`.
- **`aiToken`:** incremented by `newGame` and `undoMove`, so a pending AI calculation is discarded if the player restarts or undoes.
- **Making and unmaking moves on the same object (in place)** instead of copying the board at every node, for speed.
- **Unicode pieces** (♚♛♜♝♞♟), followed by `VS15` (`\uFE0E`) so they do not render as emoji. White and black use the same glyph; only the CSS color changes. No external images are needed.
- **The board is redrawn completely on every `render`** (only 64 elements). Clicks are handled through event delegation on `#board`.

## Problems found and their fixes
- **Noise added to pruning bounds (fixed).** At level 3, the random noise was added to the score of pruned moves, which is only a bound (α), not an exact score. Bad moves could then outrank even a mate in one. **Fix:** in `searchBestMove`, levels with noise search every root move with a full window (`-INF`). **Rule:** never add noise to a score that came from an alpha-beta cutoff.
- **No Node.js on this machine.** Tests run in Microsoft Edge in headless mode (see below).
- **"Cropped" screenshots.** Headless Edge has a minimum viewport width of 496 px. With `--window-size=400` the image is cropped, but the layout itself is correct.
- **Translation to English.** The project was first written in Portuguese and then translated. The `localStorage` key changed from `xadrez-nivel` to `chess-level`, so a level saved earlier is not restored once.

## How to run
Double-click `index.html`, or open it from VS Code with the **Live Server** extension (right-click → *Open with Live Server*).

## How to test
There is no test suite in the repository. To validate, build a test page in a temporary folder, never inside the project:
1. Copy `index.html` to the temporary folder, replace `<script src="script.js">` with the absolute `file:///...` path of this project's script, and add the test script after it.
2. In the test script:
   - write a `fromFEN(fen)` that builds the state object (including `kings`) and a `perft` function;
   - write the results into an attribute on `document.body`.
3. Run Edge and read the attribute from the dumped DOM:
   ```powershell
   & "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --headless=new --disable-gpu --allow-file-access-from-files --dump-dom "file:///<folder>/test.html"
   ```

**Perft reference values.** All of them pass on the current version:
| FEN | Depth | Nodes |
|---|---|---|
| starting position | 4 | 197281 |
| `r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -` | 3 | 97862 |
| `8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - -` | 5 | 674624 |
| `r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq -` | 3 | 9467 |
| `rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8` | 3 | 62379 |

**AI tests:**
- Mate in one at `r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq -`: levels 2 to 5 must play `Qxf7#` in 10 out of 10 tries.
- In games between levels, the higher level should beat the lower one.
- Reference timing: level 5 takes under 1 s per move in a typical middlegame.

Rerun perft after any change to `generatePseudoMoves`, `makeMove`, `unmakeMove` or `isSquareAttacked`.

## Good practices for this project
- Keep the rules engine, the AI and the interface separate. The engine never touches the DOM.
- Every `makeMove` needs a matching `unmakeMove`. Inside the search, use `try/finally` at the root.
- The AI must never modify `game.state`. Always use `cloneState`.
- Use the helpers `LOWER`, `pieceColor` and `opp` instead of `toLowerCase` in performance-critical code.
- Write comments and UI text in English. New colors and sizes go into CSS variables in `:root`.
- Validate with perft and the mate test before calling a change done.

## Known limitations
- The search does not detect repetitions and has no transposition table.
- Without a Web Worker, the UI freezes while the AI thinks (up to the level's time limit).
- Moves are by click only; there is no drag and drop.

## Suggested next steps
These ideas were suggested, but the user has not chosen any of them yet:
- Drag and drop for pieces.
- A chess clock (5, 10 or 15 minutes).
- Sounds for moves, captures, check and mate.
- A hint button (the AI's best move).
- A two-player mode on the same computer.
- Board themes.
- Saving the game in `localStorage` and exporting it as PGN.
- AI improvements: a transposition table (Zobrist hashing) and repetition detection in the search.
