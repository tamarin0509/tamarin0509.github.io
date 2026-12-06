// Shared by the browser and the offline screener. Indices always run oldest first.
function calculateValidatedLines(candles, rsi, params, passes = () => true) {
    const width = Math.max(1, Math.floor(params.swingPeriod || 10));
    const margin = params.margin ?? 1;
    const signals = [];

    function scan(sign) {
        const pivots = [], lines = [];
        const type = sign === 1 ? 'BUY' : 'SELL';
        let active = null;
        const value = (line, i) => line.rsiStart + line.slope * (i - line.tStart);
        for (let i = 0; i < rsi.length; i++) {
            // Today's close can break only a line already known yesterday.
            if (active) {
                active.drawUntil = i;
                const level = value(active, i);
                if (level < 0 || level > 100 || rsi[i] == null) active = null;
                else if (sign * (rsi[i] - level) > margin) {
                    if (passes(i, type)) signals.push({ index: i, time: candles[i].time, type,
                        price: candles[i].close, rsi: rsi[i], lineValue: +level.toFixed(2),
                        description: `RSI検証ライン（${active.touches}点）`,
                        anchors: [candles[active.tStart].time, candles[active.tEnd].time], touches: active.touches });
                    active = null; // Even a filtered breakout consumes the line.
                }
            }

            const b = i - width;
            if (b < width || rsi[b] == null) continue;
            let pivot = true;
            for (let k = b - width; k <= i; k++) {
                if (k !== b && (rsi[k] == null || sign * (rsi[k] - rsi[b]) >= 0)) { pivot = false; break; }
            }
            if (!pivot) continue;

            let best = null;
            for (const a of pivots.slice(-6)) {
                const slope = (rsi[b] - rsi[a]) / (b - a);
                if (sign * slope > 0) continue; // Resistance falls or is flat; support rises or is flat.
                const line = { tStart: a, tEnd: b, rsiStart: rsi[a], rsiEnd: rsi[b], slope,
                    touches: 2, knownAt: i, drawUntil: i };
                let intact = true;
                for (let k = a + 1; k <= i; k++) {
                    if (rsi[k] == null || sign * (rsi[k] - value(line, k)) > margin) { intact = false; break; }
                }
                if (!intact) continue;
                for (const p of pivots.slice(-6)) {
                    if (p > a && Math.abs(rsi[p] - value(line, p)) <= 1) line.touches++;
                }
                // Oldest first: ties favor the longer span to the new pivot.
                if (!best || line.touches > best.touches) best = line;
            }
            pivots.push(b);
            if (best && (!active || best.touches >= active.touches)) {
                active = best;
                lines.push(best);
            }
        }
        return { points: pivots.map(index => ({ index, time: candles[index].time, rsi: rsi[index], price: candles[index].close })),
            lines: lines.slice(-(params.nLines || 3)).reverse() };
    }

    const upper = scan(1), lower = scan(-1);
    signals.sort((a, b) => a.index - b.index);
    return { peaks: upper.points, troughs: lower.points, peakLines: upper.lines, troughLines: lower.lines, signals };
}

if (typeof module !== 'undefined') module.exports = { calculateValidatedLines };