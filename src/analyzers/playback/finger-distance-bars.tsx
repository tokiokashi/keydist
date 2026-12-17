import { FINGER_LABEL, SHORT_FINGER } from '#input/shapes/finger-names.ts';
import { ALL_FINGERS } from '#input/shapes/geometry.ts';
import { InfoButton } from '#ui/primitives/info-button.tsx';

/**
 * 配列図の横に出す、再生位置までに各指が動いた距離の累計の縦棒。値は抽出の累計をそのまま描き、再計算しない。
 * 縦軸の上端は表示の範囲を打ち終えた時の累計の最大で、範囲の中では変えない。再生が進むと棒が伸び、
 * 枠の線が範囲を打ち終えた時の累計を示す。
 */
const WIDTH = 220;
const HEIGHT = 150;
const TOP = 6;
const BOTTOM = 34;
const SIDE = 4;
/** 左手と右手の間に空けるすき間（棒の幅に対する倍率）。 */
const HAND_GAP_SLOTS = 0.6;

export const FINGER_DISTANCE_BARS_TITLE = '指ごとの移動距離の累計';

export const FINGER_DISTANCE_BARS_READING =
  '棒は表示している範囲の先頭から再生位置までに各指が動いた距離の合計です。破線の枠は範囲の最後まで打った時の合計を示し、縦軸の上端はその中で最も大きい指の値に合わせています。範囲を替えると、その範囲の先頭から数え直します。';

const formatUnits = (value: number): string => `${value.toFixed(1)}u`;

export function FingerDistanceBars({ current, rangeTotals }: { readonly current: readonly number[]; readonly rangeTotals: readonly number[] }) {
  const high = Math.max(0, ...rangeTotals);
  const span = high > 0 ? high : 1;
  const plotH = HEIGHT - TOP - BOTTOM;
  const baseline = TOP + plotH;
  const heightOf = (value: number) => (Math.max(0, value) / span) * plotH;
  const slot = (WIDTH - SIDE * 2) / (ALL_FINGERS.length + HAND_GAP_SLOTS);
  const barW = slot * 0.62;
  const leftOf = (index: number) => SIDE + (index + (index >= ALL_FINGERS.length / 2 ? HAND_GAP_SLOTS : 0)) * slot;
  const divider = SIDE + (ALL_FINGERS.length / 2 + HAND_GAP_SLOTS / 2) * slot;

  return (
    <figure className="playback-finger-distance" data-playback-finger-distance>
      <figcaption className="playback-finger-distance-heading">
        <span className="playback-finger-distance-title">{FINGER_DISTANCE_BARS_TITLE}</span>
        <InfoButton name={FINGER_DISTANCE_BARS_TITLE} description={FINGER_DISTANCE_BARS_READING} />
      </figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={FINGER_DISTANCE_BARS_TITLE}>
        <line className="playback-finger-distance-divider" x1={divider} x2={divider} y1={TOP} y2={baseline + 6} />
        <line className="playback-finger-distance-baseline" x1={SIDE} x2={WIDTH - SIDE} y1={baseline} y2={baseline} />
        {ALL_FINGERS.map((finger, index) => {
          const value = current[index] ?? 0;
          const whole = rangeTotals[index] ?? 0;
          const centre = leftOf(index) + slot / 2;
          const barH = heightOf(value);
          const wholeH = heightOf(whole);
          const tip = `${FINGER_LABEL[finger]}: ${formatUnits(value)} / ${formatUnits(whole)}`;
          return (
            <g key={finger} data-playback-finger-distance-bar={finger} data-value={value}>
              <title>{tip}</title>
              {wholeH > 0.5 ? (
                <rect className="playback-finger-distance-whole" x={centre - barW / 2} y={baseline - wholeH} width={barW} height={wholeH} rx={2} />
              ) : null}
              {barH > 0.5 ? (
                <rect className="playback-finger-distance-bar" x={centre - barW / 2} y={baseline - barH} width={barW} height={barH} rx={2} />
              ) : null}
              <text className="playback-finger-distance-label" x={centre} y={baseline + 13} textAnchor="middle">
                {SHORT_FINGER[finger]}
              </text>
            </g>
          );
        })}
        <text className="playback-finger-distance-hand" x={(SIDE + divider) / 2} y={HEIGHT - 4} textAnchor="middle">
          左手
        </text>
        <text className="playback-finger-distance-hand" x={(divider + WIDTH - SIDE) / 2} y={HEIGHT - 4} textAnchor="middle">
          右手
        </text>
      </svg>
    </figure>
  );
}
