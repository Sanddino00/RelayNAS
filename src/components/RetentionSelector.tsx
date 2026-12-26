import React, { useEffect, useState } from 'react';
import {
  RETENTION_PRESETS,
  decomposeMinutesToDuration,
  isPresetRetention,
  resolveCustomDurationMinutes,
  type CustomDurationUnit,
} from '../shared/retentionPresets';

interface RetentionSelectorProps {
  id?: string;
  ariaLabel?: string;
  value: number | null;
  onChange: (next: number | null) => void;
  allowInherit?: boolean;
  inheritLabel?: string;
  neverLabel?: string;
  compact?: boolean;
  disabled?: boolean;
}

const CUSTOM_SENTINEL = '__custom__';

export function RetentionSelector({
  id,
  ariaLabel,
  value,
  onChange,
  allowInherit = true,
  inheritLabel = 'Inherit server / global policy',
  neverLabel = 'Keep forever (never delete)',
  compact = false,
  disabled = false,
}: RetentionSelectorProps) {
  const isCustomValue = value !== null && value > 0 && !isPresetRetention(value);
  const [customMode, setCustomMode] = useState<boolean>(isCustomValue);
  const [customAmount, setCustomAmount] = useState<string>(() =>
    isCustomValue && value ? String(decomposeMinutesToDuration(value).amount) : '2'
  );
  const [customUnit, setCustomUnit] = useState<CustomDurationUnit>(() =>
    isCustomValue && value ? decomposeMinutesToDuration(value).unit : 'hours'
  );

  const [customDirty, setCustomDirty] = useState(false);

  // Sync local custom inputs when prop changes externally (e.g., switching channels)
  useEffect(() => {
    if (value !== null && value > 0 && !isPresetRetention(value)) {
      const parts = decomposeMinutesToDuration(value);
      setCustomMode(true);
      setCustomAmount(String(parts.amount));
      setCustomUnit(parts.unit);
      setCustomDirty(false);
    } else if (value === null || value === 0 || isPresetRetention(value)) {
      setCustomMode(false);
      setCustomDirty(false);
    }
  }, [value]);

  const selectValue = customMode
    ? CUSTOM_SENTINEL
    : value === null
      ? ''
      : String(value);

  function handleSelectChange(raw: string) {
    if (raw === CUSTOM_SENTINEL) {
      setCustomMode(true);
      const mins = resolveCustomDurationMinutes(customAmount, customUnit) ?? 120;
      const parts = decomposeMinutesToDuration(mins);
      setCustomAmount(String(parts.amount));
      setCustomUnit(parts.unit);
      if (compact) {
        setCustomDirty(true);
      } else {
        onChange(mins);
      }
      return;
    }
    setCustomMode(false);
    setCustomDirty(false);
    if (raw === '') {
      onChange(null);
      return;
    }
    const parsed = Number(raw);
    onChange(Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : null);
  }

  function handleCustomAmountChange(nextAmount: string) {
    setCustomAmount(nextAmount);
    if (compact) {
      setCustomDirty(true);
      return;
    }
    const mins = resolveCustomDurationMinutes(nextAmount, customUnit);
    if (mins !== null) {
      onChange(mins);
    }
  }

  function handleCustomUnitChange(nextUnit: CustomDurationUnit) {
    setCustomUnit(nextUnit);
    if (compact) {
      setCustomDirty(true);
      return;
    }
    const mins = resolveCustomDurationMinutes(customAmount, nextUnit);
    if (mins !== null) {
      onChange(mins);
    }
  }

  function commitCompactCustom() {
    const mins = resolveCustomDurationMinutes(customAmount, customUnit);
    if (mins === null) return;
    setCustomDirty(false);
    onChange(mins);
  }

  const selectClassName = compact
    ? 'px-2.5 py-1.5 text-xs rounded-md bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)] disabled:opacity-60'
    : 'w-full px-3.5 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)] disabled:opacity-60';

  const customValid = resolveCustomDurationMinutes(customAmount, customUnit) !== null;

  return (
    <div className={compact ? 'flex flex-wrap items-center justify-end gap-1.5' : 'space-y-2'}>
      <select
        id={id}
        aria-label={ariaLabel}
        value={selectValue}
        disabled={disabled}
        onChange={(e) => handleSelectChange(e.target.value)}
        className={selectClassName}
      >
        {allowInherit && <option value="">{inheritLabel}</option>}
        <option value="0">{neverLabel}</option>
        {RETENTION_PRESETS.map((preset) => (
          <option key={preset.minutes} value={String(preset.minutes)}>
            Delete after {preset.label}
          </option>
        ))}
        <option value={CUSTOM_SENTINEL}>Custom duration...</option>
      </select>

      {customMode && (
        <div className={compact ? 'flex items-center gap-1.5' : 'grid grid-cols-2 gap-2'}>
          <input
            type="number"
            min={1}
            max={3650}
            step={1}
            value={customAmount}
            disabled={disabled}
            onChange={(e) => handleCustomAmountChange(e.target.value)}
            onKeyDown={(e) => {
              if (compact && e.key === 'Enter') {
                e.preventDefault();
                commitCompactCustom();
              }
            }}
            aria-label={ariaLabel ? `${ariaLabel} amount` : 'Custom deletion time amount'}
            className={
              compact
                ? 'w-16 px-2 py-1.5 text-xs rounded-md bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] font-mono tabular-nums focus:outline-none focus:border-[var(--rn-accent)]'
                : 'w-full px-3 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] font-mono tabular-nums focus:outline-none focus:border-[var(--rn-accent)]'
            }
          />
          <select
            value={customUnit}
            disabled={disabled}
            onChange={(e) => handleCustomUnitChange(e.target.value as CustomDurationUnit)}
            aria-label={ariaLabel ? `${ariaLabel} unit` : 'Custom deletion time unit'}
            className={
              compact
                ? 'px-2 py-1.5 text-xs rounded-md bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]'
                : 'w-full px-3 py-2 text-sm rounded-lg bg-[var(--rn-input-bg)] border border-[var(--rn-border)] text-[var(--rn-text-primary)] focus:outline-none focus:border-[var(--rn-accent)]'
            }
          >
            <option value="minutes">Minutes</option>
            <option value="hours">Hours</option>
            <option value="days">Days</option>
          </select>
          {compact && (
            <button
              type="button"
              disabled={disabled || !customValid || !customDirty}
              onClick={commitCompactCustom}
              className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-[var(--rn-accent)] hover:bg-[var(--rn-accent-hover)] text-white disabled:opacity-40"
            >
              Apply
            </button>
          )}
        </div>
      )}
    </div>
  );
}
