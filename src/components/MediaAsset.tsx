import React, { useEffect, useState } from 'react';
import type { CustomReaction } from '../shared/types';
import { getCachedMediaUrl, loadAuthorizedMediaUrl } from '../client/mediaCache';

export function useAuthorizedMediaUrl(url: string | null, token: string): string | null {
  const [src, setSrc] = useState<string | null>(() => (url ? getCachedMediaUrl(url) : null));

  useEffect(() => {
    if (!url || !token) {
      setSrc(null);
      return;
    }
    const cached = getCachedMediaUrl(url);
    if (cached) {
      setSrc(cached);
      return;
    }
    let active = true;
    void loadAuthorizedMediaUrl(url, token).then((resolved) => {
      if (active) setSrc(resolved);
    });
    return () => {
      active = false;
    };
  }, [url, token]);

  return src;
}

export function BotTag({ className = '' }: { className?: string }) {
  return (
    <span
      aria-label="Bot account"
      className={`inline-flex items-center px-1.5 py-[1px] rounded text-[10px] font-semibold uppercase tracking-wide bg-[var(--rn-accent)] text-white leading-tight shrink-0 select-none ${className}`}
    >
      BOT
    </span>
  );
}

interface CustomIconImgProps {
  iconId: string | null | undefined;
  token: string;
  alt: string;
  fallbackText: string;
  fallbackIcon?: React.ReactNode;
  fallbackBg?: string;
  className?: string;
}

export function CustomIconImg({
  iconId,
  token,
  alt,
  fallbackText,
  fallbackIcon,
  fallbackBg = '#0095D5',
  className = 'w-9 h-9 rounded-full',
}: CustomIconImgProps) {
  const src = useAuthorizedMediaUrl(iconId ? `/api/icons/${iconId}` : null, token);

  if (src) {
    return (
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        className={`${className} object-cover shrink-0`}
      />
    );
  }

  return (
    <div
      className={`${className} flex items-center justify-center font-semibold text-white shrink-0 select-none`}
      style={{ backgroundColor: fallbackBg }}
    >
      {fallbackIcon ?? fallbackText}
    </div>
  );
}

interface RoleBadgeIconProps {
  iconId: string | null | undefined;
  token: string;
  roleName: string;
  roleColor?: string | null;
}

export function RoleIconInline({ iconId, token, roleName, roleColor }: RoleBadgeIconProps) {
  const src = useAuthorizedMediaUrl(iconId ? `/api/icons/${iconId}` : null, token);
  if (!src) return null;
  return (
    <img
      src={src}
      alt={`${roleName} role icon`}
      title={roleName}
      referrerPolicy="no-referrer"
      className="w-3.5 h-3.5 rounded-sm object-cover shrink-0"
      style={roleColor ? { outline: `1px solid ${roleColor}55` } : undefined}
    />
  );
}

interface CustomReactionMediaProps {
  reaction: CustomReaction;
  token: string;
  sizeClass?: string;
}

export function CustomReactionMedia({
  reaction,
  token,
  sizeClass = 'w-5 h-5',
}: CustomReactionMediaProps) {
  const src = useAuthorizedMediaUrl(`/api/custom-reactions/${reaction.id}/media`, token);

  if (!src) {
    return (
      <span
        className={`${sizeClass} inline-flex items-center justify-center rounded bg-white/10 text-[9px] font-mono`}
      >
        :{reaction.name.slice(0, 2)}:
      </span>
    );
  }

  if (reaction.mediaKind === 'video') {
    return (
      <video
        src={src}
        autoPlay
        loop
        muted
        playsInline
        title={`:${reaction.name}:`}
        className={`${sizeClass} rounded object-contain shrink-0`}
      />
    );
  }

  return (
    <img
      src={src}
      alt={`:${reaction.name}:`}
      title={`:${reaction.name}:`}
      referrerPolicy="no-referrer"
      className={`${sizeClass} rounded object-contain shrink-0`}
    />
  );
}
