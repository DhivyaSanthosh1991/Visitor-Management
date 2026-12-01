import React from 'react';
import { seatLabel, seatZonesOf } from './coworkUtils';

// Floor plan of the StartupTN co-working hall (Nandanam, Chennai), drawn from the hand sketch.
// To correct which seat number sits where, edit the numbers below (one list per row of chairs).
const n = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => seatLabel(a + i));

export const FLOOR_PLANS = {
  Chennai: {
    zones: [
      {
        title: 'Main hall',
        blocks: [
          { kind: 'table', label: 'Table A', top: n(1, 4), bottom: n(5, 8) },
          { kind: 'row', blocks: [
            { kind: 'table', label: 'Small table', small: true, top: n(9, 9), bottom: n(10, 10) },
            { kind: 'wall', label: 'Wall' },
          ] },
          { kind: 'table', label: 'Table B', top: n(11, 14), bottom: n(15, 18) },
          { kind: 'chairs', label: 'Along the wall', seats: n(19, 21) },
        ],
      },
      {
        title: 'Separate cabin · 12 seats',
        blocks: [{ kind: 'chairs', label: 'Left side', seats: n(22, 27) }, { kind: 'chairs', label: 'Right side', seats: n(28, 33) }],
      },
      { title: "Chairman's cabin", note: 'Not part of the co-working seats', blocks: [] },
    ],
  },
};

// ---- Regional hubs, drawn from the architect layouts. Each list is one row of chairs; edit the numbers to move a seat. ----
// Benches: top row faces bottom row. Counts match the hub totals; the exact chair-to-number order is a first guess.
const bench = (label, a, perRow) => ({ kind: 'table', label, top: n(a, a + perRow - 1), bottom: n(a + perRow, a + 2 * perRow - 1) });

FLOOR_PLANS.Coimbatore = { zones: [
  { title: 'Co-working space · 52 seats', layout: 'row', blocks: [bench('Bench 1', 1, 13), bench('Bench 2', 27, 13)] },
  { title: 'Co-working space · 9 seats (near training rooms)', blocks: [{ kind: 'table', label: 'Bench', top: n(53, 57), bottom: n(58, 61) }] },
] };
FLOOR_PLANS.Thanjavur = { zones: [
  { title: 'Working station · 20 seats', layout: 'row', blocks: [bench('Bench 1', 1, 5), bench('Bench 2', 11, 5)] },
  { title: 'Working station · 12 seats (beside the TL cabin)', layout: 'row', blocks: [bench('Bench 1', 21, 3), bench('Bench 2', 27, 3)] },
] };
FLOOR_PLANS.Villupuram = { zones: [
  { title: 'Co-working space · 27 seats', layout: 'row', blocks: [
    bench('Left bench 1', 1, 3), bench('Left bench 2', 7, 3),
    { kind: 'chairs', label: 'Centre', seats: n(13, 15) },
    bench('Right bench 1', 16, 3), bench('Right bench 2', 22, 3),
  ] },
] };
FLOOR_PLANS.Erode = { zones: [
  { title: 'Workstation 1 · 20 seats', layout: 'row', blocks: [bench('Bench 1', 1, 5), bench('Bench 2', 11, 5)] },
  { title: 'Workstation 2 · 10 seats', blocks: [bench('Bench', 21, 5)] },
] };
FLOOR_PLANS.Thoothukudi = { zones: [
  { title: 'Office 2 · 35 seats (beside the conference hall)', blocks: [{ kind: 'chairs', label: 'North row', seats: n(1, 18) }, { kind: 'chairs', label: 'South row', seats: n(19, 35) }] },
  { title: 'Office 1 · 20 seats (beside the board room)', blocks: [{ kind: 'chairs', label: 'Front row', seats: n(36, 42) }, { kind: 'chairs', label: 'Back row', seats: n(43, 55) }] },
] };

const T = { vacant: ['#F0FDF4', '#86efac', '#166534'], taken: ['#F3F4F6', '#d1d5db', '#6b7280'], mine: ['#EFF6FF', '#93c5fd', '#1e3a8a'], selected: ['#DBEAFE', '#2B4C7E', '#1e3a8a'] };

// getState(seat) -> { kind: 'vacant'|'taken'|'mine'|'selected', sub?: string, title?: string }
export default function SeatPlan({ district, pool, getState, onPick }) {
  const plan = FLOOR_PLANS[district];
  const Chair = ({ seat }) => {
    const s = getState(seat) || { kind: 'vacant' };
    const [bg, bd, fg] = T[s.kind] || T.vacant;
    const clickable = !!onPick && s.kind !== 'taken';
    return (
      <button type="button" disabled={!onPick || s.kind === 'taken'} onClick={() => clickable && onPick(seat)} title={s.title || seat}
        style={{ width: '58px', height: '50px', padding: '2px', borderRadius: '8px 8px 14px 14px', border: `1.5px solid ${bd}`, background: bg, color: fg,
          cursor: clickable ? 'pointer' : 'default', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', lineHeight: 1.1, fontSize: '0.78rem', fontWeight: s.kind === 'selected' ? '700' : '600' }}>
        {seat.replace('Cowork-', '')}
        <span style={{ fontSize: '0.58rem', fontWeight: '400', maxWidth: '54px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.sub || ''}</span>
      </button>
    );
  };
  const Row = ({ seats }) => <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', justifyContent: 'center' }}>{seats.map(x => <Chair key={x} seat={x} />)}</div>;

  const Block = ({ b }) => {
    if (b.kind === 'row') return <div style={{ display: 'flex', gap: '1rem', alignItems: 'stretch', flexWrap: 'wrap' }}>{b.blocks.map((x, i) => <Block key={i} b={x} />)}</div>;
    if (b.kind === 'wall') return <div style={{ flex: 1, minWidth: '150px', minHeight: '110px', border: '1.5px dashed #9ca3af', borderRadius: '8px', background: '#F9FAFB', color: '#6b7280', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.85rem' }}>{b.label}</div>;
    if (b.kind === 'chairs') return (
      <div style={{ padding: '0.5rem', borderBottom: '3px solid #9ca3af' }}>
        <Row seats={b.seats} />
        <div style={{ textAlign: 'center', fontSize: '0.7rem', color: '#6b7280', marginTop: '4px' }}>{b.label}</div>
      </div>);
    return ( // table with chairs on both long sides
      <div style={{ display: 'inline-block' }}>
        <Row seats={b.top} />
        <div style={{ margin: '6px 0', height: b.small ? '30px' : '34px', background: '#E7DCCB', border: '1px solid #cdbba0', borderRadius: '6px', color: '#7c6a50', fontSize: '0.72rem', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{b.label}</div>
        <Row seats={b.bottom} />
      </div>);
  };

  if (!plan) {
    const zones = seatZonesOf(district);
    const grid = (seats) => <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(62px, 1fr))', gap: '6px' }}>{seats.map(x => <Chair key={x} seat={x} />)}</div>;
    if (zones.length < 2) return grid(pool);
    return <div>{zones.map(z => (
      <div key={z.title} style={{ border: '1px solid #e5e7eb', borderRadius: '10px', padding: '0.75rem 1rem', marginBottom: '0.75rem' }}>
        <div style={{ fontSize: '0.8rem', fontWeight: '700', color: '#2B4C7E', marginBottom: '0.5rem' }}>{z.title}</div>{grid(z.seats)}
      </div>))}</div>;
  }
  const placed = new Set(plan.zones.flatMap(z => (z.blocks || []).flatMap(function f(b) { return b.blocks ? b.blocks.flatMap(f) : [...(b.top || []), ...(b.bottom || []), ...(b.seats || [])]; })));
  const extra = pool.filter(x => !placed.has(x));
  return (
    <div>
      {plan.zones.map(z => (
        <div key={z.title} style={{ border: '1px solid #e5e7eb', borderRadius: '10px', padding: '0.75rem 1rem', marginBottom: '0.75rem', background: z.blocks.length ? '#fff' : '#F9FAFB' }}>
          <div style={{ fontSize: '0.8rem', fontWeight: '700', color: '#2B4C7E', marginBottom: '0.5rem' }}>{z.title} {z.note && <span style={{ fontWeight: '400', color: '#9ca3af' }}>· {z.note}</span>}</div>
          <div style={{ display: 'flex', flexDirection: (z.layout === 'row' || z.title.startsWith('Separate')) ? 'row' : 'column', gap: '0.9rem', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
            {z.blocks.map((b, i) => <Block key={i} b={b} />)}
          </div>
        </div>))}
      {extra.length > 0 && <div style={{ border: '1px solid #e5e7eb', borderRadius: '10px', padding: '0.75rem 1rem' }}><div style={{ fontSize: '0.8rem', color: '#6b7280', marginBottom: '0.5rem' }}>Other seats</div><Row seats={extra} /></div>}
    </div>
  );
}
