'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

// Matches the width of the edge gradients (w-10).
const FADE_WIDTH = 40;

/**
 * Horizontally scrollable tab navigation. Gradients mark the sides with more tabs, and the
 * active tab (marked with `aria-current`) is scrolled into the visible part of the bar.
 */
export function ScrollableTabBar({ label, activeKey, children }: { label: string; activeKey: string; children: ReactNode }) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const [overflow, setOverflow] = useState({ left: false, right: false });

  const updateOverflow = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    // 1px tolerance for fractional scroll positions on zoomed or high density screens.
    const left = scroller.scrollLeft > 1;
    const right = scroller.scrollWidth - scroller.clientWidth - scroller.scrollLeft > 1;
    setOverflow(previous => previous.left === left && previous.right === right ? previous : { left, right });
  }, []);

  // Moves only the bar; scrollIntoView() could also scroll the page vertically.
  const revealActiveTab = useCallback(() => {
    const scroller = scrollerRef.current;
    const tab = scroller?.querySelector('[aria-current]');
    if (!scroller || !tab) return;
    const bar = scroller.getBoundingClientRect();
    const rect = tab.getBoundingClientRect();
    let distance = 0;
    if (rect.left < bar.left + FADE_WIDTH) distance = rect.left - bar.left - FADE_WIDTH;
    else if (rect.right > bar.right - FADE_WIDTH) distance = rect.right - bar.right + FADE_WIDTH;
    if (distance === 0) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    scroller.scrollTo({ left: scroller.scrollLeft + distance, behavior: reducedMotion ? 'instant' : 'smooth' });
  }, []);

  useEffect(() => {
    revealActiveTab();
  }, [activeKey, revealActiveTab]);

  useEffect(() => {
    // The nav grows when tabs appear after the feature keys have loaded.
    const observer = new ResizeObserver(() => {
      revealActiveTab();
      updateOverflow();
    });
    if (scrollerRef.current) observer.observe(scrollerRef.current);
    if (navRef.current) observer.observe(navRef.current);
    return () => observer.disconnect();
  }, [revealActiveTab, updateOverflow]);

  return (
    <div className="relative mb-8">
      <div ref={scrollerRef} onScroll={updateOverflow} className="overflow-x-auto">
        <nav ref={navRef} aria-label={label} className="flex w-max min-w-full gap-4 border-b border-border sm:gap-8">
          {children}
        </nav>
      </div>
      {overflow.left && (
        <div aria-hidden="true" data-testid="tab-fade-left" className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-background to-transparent" />
      )}
      {overflow.right && (
        <div aria-hidden="true" data-testid="tab-fade-right" className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-background to-transparent" />
      )}
    </div>
  );
}
