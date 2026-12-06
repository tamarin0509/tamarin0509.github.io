const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateValidatedLines } = require('./validated_lines');

function analyze(values, passes) {
    const candles = values.map((v, i) => ({ time: `day-${i}`, close: 100 }));
    return calculateValidatedLines(candles, values, { swingPeriod: 1, margin: 1, nLines: 10 }, passes);
}

const values = [45, 60, 42, 55, 40, 50, 35, 51, 39, 52];
for (const type of ['BUY', 'SELL']) {
    test(`${type}: three confirmed contacts, first break only, stable under replay`, () => {
        const input = type === 'BUY' ? values : values.map(v => 100 - v);
        const result = analyze(input);
        const signals = result.signals.filter(s => s.type === type);
        assert.deepEqual(signals.map(s => [s.index, s.anchors, s.touches]), [
            [7, ['day-1', 'day-5'], 3], [9, ['day-1', 'day-7'], 2]
        ]);
        const line = (type === 'BUY' ? result.peakLines : result.troughLines).find(l => l.tEnd === 5);
        assert.equal(line.knownAt, 6);
        assert.equal(line.drawUntil, 7);
        for (let i = 0; i < input.length; i++) {
            assert.deepEqual(analyze(input.slice(0, i + 1)).signals, result.signals.filter(s => s.index <= i));
        }
        assert.deepEqual(analyze(input, i => i !== 7).signals.filter(s => s.type === type), signals.slice(1));
    });
}

test('resistance cannot cut through an intervening RSI peak', () => {
    const result = analyze([48, 62, 49, 67, 48, 57, 42]);
    assert.deepEqual(result.peakLines.map(l => [l.tStart, l.tEnd]), [[3, 5]]);
});