import React, { useState, useEffect, useRef } from 'react';

// Date field that shows and accepts dd/mm/yyyy. Digits only; the slashes are added as you type.
// Works with ISO strings (yyyy-mm-dd) like a normal date input: value in, e.target.value out.
const toDmy = (v) => (/^\d{4}-\d{2}-\d{2}/.test(v || '') ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : '');
const toIso = (t) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
  if (!m) return '';
  const d = +m[1], mo = +m[2], y = +m[3];
  const dt = new Date(y, mo - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d ? `${m[3]}-${m[2]}-${m[1]}` : '';
};
const fmt = (digits) => { const d = digits.slice(0, 8); return d.length > 4 ? `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}` : d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d; };

const DateInput = ({ value, onChange, min, max, style, placeholder, readOnly, required, disabled, className, onBlur, autoFocus }) => {
  const [txt, setTxt] = useState(toDmy(value));
  const pick = useRef(null);
  useEffect(() => { if ((value || '').slice(0, 10) !== toIso(txt)) setTxt(toDmy(value)); /* eslint-disable-next-line */ }, [value]);

  const iso = toIso(txt);
  const outOfRange = !!iso && ((min && iso < min) || (max && iso > max));
  const emit = (v) => onChange && onChange({ target: { value: v } });

  const handle = (e) => {
    if (readOnly || disabled) return;
    let digits = e.target.value.replace(/\D/g, '');
    const oldDigits = txt.replace(/\D/g, '');
    // A deleted slash alone should delete the digit before it
    if (e.target.value.length < txt.length && digits === oldDigits) digits = digits.slice(0, -1);
    const next = fmt(digits);
    setTxt(next);
    const v = toIso(next);
    emit(v && !((min && v < min) || (max && v > max)) ? v : '');
  };

  const base = style || {};
  return (
    <div style={{ position: 'relative', display: 'block', flex: base.flex, minWidth: base.minWidth, width: base.width, maxWidth: base.maxWidth }}>
      <input type="text" inputMode="numeric" autoComplete="off" value={txt} onChange={handle} onBlur={onBlur} autoFocus={autoFocus}
        placeholder={placeholder || 'dd/mm/yyyy'} maxLength={10} readOnly={readOnly} disabled={disabled} required={required} className={className}
        title={outOfRange ? 'This date is not allowed here' : 'Type the date as dd/mm/yyyy'}
        style={{ ...base, width: '100%', minWidth: 0, boxSizing: 'border-box', paddingRight: readOnly ? base.paddingRight : '2.2rem', ...(outOfRange ? { borderColor: '#dc2626', background: '#fef2f2' } : {}) }} />
      {!readOnly && !disabled && (
        <>
          <button type="button" tabIndex={-1} onClick={() => { try { pick.current && pick.current.showPicker(); } catch (e) { /* older browsers: typing still works */ } }}
            style={{ position: 'absolute', right: '0.45rem', top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'transparent', cursor: 'pointer', fontSize: '1rem', padding: 0 }} aria-label="Pick a date">📅</button>
          <input ref={pick} type="date" tabIndex={-1} min={min} max={max || '2100-12-31'} value={iso || ''} onChange={(e) => { setTxt(toDmy(e.target.value)); emit(e.target.value); }}
            style={{ position: 'absolute', right: 0, bottom: 0, width: 0, height: 0, opacity: 0, pointerEvents: 'none', border: 0, padding: 0 }} />
        </>
      )}
    </div>
  );
};

export default DateInput;
