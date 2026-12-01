'use client';
import { useEffect, useState } from 'react';
import { timeAgo } from './common';

/** Relative time rendered on the client only, so server and client HTML match. */
export function TimeAgo({ date, prefix = '' }: { date: string | Date | null | undefined; prefix?: string }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    setText(timeAgo(date));
    const t = setInterval(() => setText(timeAgo(date)), 30_000);
    return () => clearInterval(t);
  }, [date]);
  return <span suppressHydrationWarning>{text === null ? '' : `${prefix}${text}`}</span>;
}
