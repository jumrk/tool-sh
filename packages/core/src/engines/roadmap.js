/**
 * @fileoverview Baccarat Roadmap Engine:
 * Bead Plate (6-row), Big Road (with Tie `/` counts and Dragon Tail),
 * Derived Roads (Big Eye Boy, Small Road, Cockroach Pig),
 * pattern metrics (streaks, chop rate, 2-2 rate), and statistical independence tests.
 * Explicitly rejects deterministic pattern predictability ("bẻ cầu / theo bệt không đảm bảo trúng").
 */

import {
  chiSquareGoodnessOfFit,
  runsTest
} from './statistical.js';
import {
  THEORETICAL_P_BANKER,
  THEORETICAL_P_PLAYER,
  THEORETICAL_P_TIE
} from './shoe-probability.js';

const MAX_ROWS = 6;

/**
 * Builds the 6-row Bead Plate (Bảng Giọt / Đĩa Ngọc).
 * @param {Array<import('../types.js').BaccaratHandObservation>} hands
 */
function buildBeadPlate(hands) {
  const cells = hands.map((h, i) => ({
    handIndex: h.handIndex,
    outcome: h.outcome,
    row: i % MAX_ROWS,
    col: Math.floor(i / MAX_ROWS),
    bankerPair: Boolean(h.sideEvents?.bankerPair),
    playerPair: Boolean(h.sideEvents?.playerPair),
    natural: Boolean(h.sideEvents?.natural),
    superSix: Boolean(h.sideEvents?.superSix)
  }));
  const cols = cells.length > 0 ? Math.floor((cells.length - 1) / MAX_ROWS) + 1 : 0;
  return {
    rows: MAX_ROWS,
    cols,
    cells
  };
}

/**
 * Builds logical Big Road columns + physical 6-row grid cells (with Dragon Tail).
 * Ties increment the preceding cell's `tieCount` without starting a new column.
 *
 * @param {Array<import('../types.js').BaccaratHandObservation>} hands
 */
function buildBigRoad(hands) {
  /** @type {Array<{ colIndex: number, side: 'B'|'P', length: number, entries: Array<{ handIndex: number, tieCount: number, superSix: boolean }> }>} */
  const logicalColumns = [];
  let leadingTies = 0;

  for (const h of hands) {
    if (h.outcome === 'T') {
      if (logicalColumns.length === 0) {
        leadingTies += 1;
      } else {
        const lastCol = logicalColumns[logicalColumns.length - 1];
        const lastEntry = lastCol.entries[lastCol.entries.length - 1];
        lastEntry.tieCount += 1;
      }
      continue;
    }

    const side = h.outcome;
    const superSix = Boolean(h.sideEvents?.superSix);
    if (logicalColumns.length === 0 || logicalColumns[logicalColumns.length - 1].side !== side) {
      logicalColumns.push({
        colIndex: logicalColumns.length,
        side,
        length: 1,
        entries: [{ handIndex: h.handIndex, tieCount: leadingTies, superSix }]
      });
      leadingTies = 0;
    } else {
      const col = logicalColumns[logicalColumns.length - 1];
      col.length += 1;
      col.entries.push({ handIndex: h.handIndex, tieCount: 0, superSix });
    }
  }

  // Place onto physical 6-row grid handling Dragon Tail horizontal turns
  const occupied = new Set();
  const gridCells = [];
  let maxPhysicalCol = 0;
  let dragonTailCount = 0;

  for (const col of logicalColumns) {
    let curCol = col.colIndex;
    // Shift start column right if already occupied by an earlier dragon tail
    while (occupied.has(`${curCol},0`)) {
      curCol += 1;
    }

    let curRow = 0;
    let turned = false;
    for (let i = 0; i < col.entries.length; i += 1) {
      if (i > 0) {
        if (!turned && curRow + 1 < MAX_ROWS && !occupied.has(`${curCol},${curRow + 1}`)) {
          curRow += 1;
        } else {
          turned = true;
          dragonTailCount += 1;
          curCol += 1;
        }
      }
      occupied.add(`${curCol},${curRow}`);
      if (curCol > maxPhysicalCol) maxPhysicalCol = curCol;
      gridCells.push({
        col: curCol,
        row: curRow,
        logicalCol: col.colIndex,
        logicalRow: i,
        side: col.side,
        tieCount: col.entries[i].tieCount,
        handIndex: col.entries[i].handIndex,
        superSix: col.entries[i].superSix,
        isDragonTail: turned
      });
    }
  }

  return {
    rows: MAX_ROWS,
    cols: gridCells.length > 0 ? maxPhysicalCol + 1 : 0,
    logicalColumns,
    gridCells,
    leadingTies,
    dragonTailCount
  };
}

/**
 * Computes a Derived Road ('R' | 'B') using standard Punto Banco lookback `k`:
 *  k = 1 -> Big Eye Boy (Đường Mắt To)
 *  k = 2 -> Small Road (Đường Nhỏ)
 *  k = 3 -> Cockroach Pig (Đường Gián)
 *
 * @param {Array<{ length: number }>} logicalColumns
 * @param {number} lookback
 */
function buildDerivedRoad(logicalColumns, lookback) {
  /** @type {Array<'R'|'B'>} */
  const sequence = [];

  for (let c = lookback; c < logicalColumns.length; c += 1) {
    const colLen = logicalColumns[c].length;
    for (let r = 0; r < colLen; r += 1) {
      // Starting entry point rule: skip first cell of column `lookback` (start at c=lookback, r=1 or c=lookback+1, r=0)
      if (c === lookback && r === 0) continue;

      if (r === 0) {
        // New column: compare lengths of (c - 1) and (c - 1 - lookback)
        if (c - 1 - lookback < 0) continue;
        const lenPrev = logicalColumns[c - 1].length;
        const lenRef = logicalColumns[c - 1 - lookback].length;
        sequence.push(lenPrev === lenRef ? 'R' : 'B');
      } else {
        // Continuing down column c: check cell (c - lookback, r) vs (c - lookback, r - 1)
        const refLen = logicalColumns[c - lookback].length;
        if (r < refLen || r > refLen) {
          sequence.push('R');
        } else {
          // r === refLen -> previous row existed, current row is empty
          sequence.push('B');
        }
      }
    }
  }

  // Group derived road into columns (switching when R <-> B changes)
  const columns = [];
  for (const mark of sequence) {
    if (columns.length === 0 || columns[columns.length - 1].color !== mark) {
      columns.push({ color: mark, length: 1 });
    } else {
      columns[columns.length - 1].length += 1;
    }
  }

  const redCount = sequence.filter((x) => x === 'R').length;
  const blueCount = sequence.length - redCount;

  return {
    lookback,
    sequence,
    columns,
    totalMarks: sequence.length,
    redCount,
    blueCount,
    latestColor: sequence.length > 0 ? sequence[sequence.length - 1] : null
  };
}

/**
 * Full Baccarat roadmap + pattern + statistical independence analysis.
 * @param {Array<import('../types.js').BaccaratHandObservation>} hands
 */
export function analyzeRoadmap(hands) {
  const n = hands.length;
  const beadPlate = buildBeadPlate(hands);
  const bigRoad = buildBigRoad(hands);
  const logicalCols = bigRoad.logicalColumns;

  const bigEyeBoy = buildDerivedRoad(logicalCols, 1);
  const smallRoad = buildDerivedRoad(logicalCols, 2);
  const cockroachPig = buildDerivedRoad(logicalCols, 3);

  const nonTieSequence = hands.filter((h) => h.outcome !== 'T').map((h) => h.outcome);
  const bankerCount = hands.filter((h) => h.outcome === 'B').length;
  const playerCount = hands.filter((h) => h.outcome === 'P').length;
  const tieCount = hands.filter((h) => h.outcome === 'T').length;

  let maxBankerStreak = 0;
  let maxPlayerStreak = 0;
  let singleChopCols = 0;
  let twoByTwoTransitions = 0;

  for (let i = 0; i < logicalCols.length; i += 1) {
    const col = logicalCols[i];
    if (col.side === 'B' && col.length > maxBankerStreak) maxBankerStreak = col.length;
    if (col.side === 'P' && col.length > maxPlayerStreak) maxPlayerStreak = col.length;
    if (col.length === 1 && i < logicalCols.length - 1) singleChopCols += 1;
    if (i > 0 && col.length === 2 && logicalCols[i - 1].length === 2) {
      twoByTwoTransitions += 1;
    }
  }

  const lastCol = logicalCols.length > 0 ? logicalCols[logicalCols.length - 1] : null;
  const currentStreak = lastCol
    ? { side: lastCol.side, length: lastCol.length }
    : { side: null, length: 0 };

  const completedCols = Math.max(0, logicalCols.length - 1);
  const chopRate = completedCols > 0 ? Number((singleChopCols / completedCols).toFixed(4)) : 0;
  const twoByTwoRate = completedCols > 0 ? Number((twoByTwoTransitions / completedCols).toFixed(4)) : 0;

  // Statistical independence & Goodness-of-Fit checks
  const bpBinary = nonTieSequence.map((s) => (s === 'B' ? 1 : 0));
  const runs = runsTest(bpBinary);
  const chiSquare =
    n >= 20
      ? chiSquareGoodnessOfFit(
          [bankerCount, playerCount, tieCount],
          [n * THEORETICAL_P_BANKER, n * THEORETICAL_P_PLAYER, n * THEORETICAL_P_TIE]
        )
      : null;

  let patternLabel = 'CHƯA ĐỦ VÁN ĐỂ NHẬN DIỆN CẦU';
  if (logicalCols.length >= 3) {
    if (currentStreak.length >= 4) {
      patternLabel = `Đang có bệt ${currentStreak.side === 'B' ? 'Nhà Cái' : 'Nhà Con'} (${currentStreak.length} tay)`;
    } else if (chopRate >= 0.65 && completedCols >= 4) {
      patternLabel = 'Cầu nhảy (1-1) xuất hiện nhiều trong lịch sử gần đây';
    } else if (twoByTwoRate >= 0.4 && completedCols >= 4) {
      patternLabel = 'Có đoạn cầu 2-2 trong lịch sử gần đây';
    } else {
      patternLabel = 'Phân bố B/P hỗn hợp bình thường';
    }
  }

  return {
    totalHands: n,
    counts: {
      banker: bankerCount,
      player: playerCount,
      tie: tieCount,
      nonTie: nonTieSequence.length
    },
    beadPlate,
    bigRoad: {
      rows: bigRoad.rows,
      cols: bigRoad.cols,
      columnCount: logicalCols.length,
      logicalColumns: logicalCols,
      gridCells: bigRoad.gridCells,
      leadingTies: bigRoad.leadingTies,
      dragonTailCount: bigRoad.dragonTailCount
    },
    derivedRoads: {
      bigEyeBoy,
      smallRoad,
      cockroachPig
    },
    patterns: {
      currentStreak,
      maxBankerStreak,
      maxPlayerStreak,
      chopRate,
      twoByTwoRate,
      patternLabel
    },
    independenceTests: {
      runsTest: runs,
      chiSquareGoodnessOfFit: chiSquare,
      predictivePatternClaim: false,
      patternConclusion:
        'Bẻ cầu hay theo bệt đều không đảm bảo trúng; các đường cầu (Big Road, Big Eye Boy, Small Road, Cockroach Pig) chỉ mô tả kết quả đã qua, không tạo lợi thế xác định cho ván tiếp theo.'
    }
  };
}
