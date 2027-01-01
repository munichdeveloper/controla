'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { useMessages } from '@/lib/i18n';
import { setup } from '@/lib/i18n/messages/setup';

/** Progress and heading of one wizard step. Mount one per step (key), so the heading gets the focus. */
export function StepFrame({ position, total, title, children }: {
  position: number;
  total: number;
  title: string;
  children: ReactNode;
}) {
  const t = useMessages(setup);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  return (
    <div className="mx-auto w-full max-w-xl">
      <p className="font-mono text-xs uppercase tracking-widest text-primary">
        {t.stepOf(position, total)}
      </p>
      <h1 ref={heading} tabIndex={-1} className="mt-3 break-words text-3xl font-semibold tracking-tight text-foreground focus:outline-none">
        {title}
      </h1>
      <div className="mt-6 rounded-2xl border border-border bg-card p-5 sm:p-6">{children}</div>
    </div>
  );
}
