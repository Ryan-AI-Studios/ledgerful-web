"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import type { FocusEvent, KeyboardEvent } from "react";
import { Menu, X } from "lucide-react";
import { mainNavigation } from "@/lib/content/navigation";
import { launchTruth } from "@/lib/content/launch-facts";
import { BrandMark } from "./brand-mark";
import { ThemeToggle } from "./theme-toggle";

/**
 * The compact-width menu is a native <details>. The browser owns open/closed,
 * so it works without JavaScript. These handlers only close it (Escape, link
 * choice, outside press, focus leaving, navigation) by setting the DOM
 * property. They never write inline styles (CSP style-src 'self').
 */
function closeMenu(menu: HTMLDetailsElement | null, returnFocus: boolean) {
  if (!menu?.open) return;
  menu.open = false;
  if (returnFocus) menu.querySelector<HTMLElement>("summary")?.focus();
}

export function SiteHeader() {
  const pathname = usePathname();
  const headerRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLDetailsElement>(null);
  const lastPathname = useRef(pathname);

  // Close after a client navigation. Skipped on first mount so a visitor who
  // opened the menu before hydration finished does not see it snap shut.
  useEffect(() => {
    if (lastPathname.current === pathname) return;
    lastPathname.current = pathname;
    closeMenu(menuRef.current, false);
  }, [pathname]);

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      const header = headerRef.current;
      if (header && event.target instanceof Node && !header.contains(event.target)) {
        closeMenu(menuRef.current, false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") closeMenu(menuRef.current, true);
  }

  function onBlur(event: FocusEvent<HTMLElement>) {
    const next = event.relatedTarget;
    if (next instanceof Node && !event.currentTarget.contains(next)) {
      closeMenu(menuRef.current, false);
    }
  }

  // Attached to each link in the panel, the wordmark and Install, so the
  // handler sits on an interactive element and needs no lint exception.
  function onLinkChoice() {
    closeMenu(menuRef.current, false);
  }

  return (
    <header className="site-header" ref={headerRef} onKeyDown={onKeyDown} onBlur={onBlur}>
      <BrandMark onClick={onLinkChoice} />
      <div className="header-actions">
        <details className="site-menu" ref={menuRef}>
          <summary className="site-menu-toggle">
            <Menu className="site-menu-icon site-menu-icon--closed" size={18} strokeWidth={2} aria-hidden="true" />
            <X className="site-menu-icon site-menu-icon--open" size={18} strokeWidth={2} aria-hidden="true" />
            <span>Menu</span>
          </summary>
        </details>
        <div className="site-menu-panel">
          <nav className="site-nav" aria-label="Primary navigation">
            {mainNavigation.map((item) => {
              const basePath = item.href.split("#")[0];
              const isActive =
                basePath === "/"
                  ? pathname === "/"
                  : pathname === basePath || pathname.startsWith(basePath + "/");
              return (
                <Link
                  href={item.href}
                  key={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={isActive ? "nav-link-active" : undefined}
                  onClick={onLinkChoice}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <Link
            href={launchTruth.facts.repository.href}
            className="header-github"
            aria-label="GitHub repository"
            target="_blank"
            rel="noopener noreferrer"
            onClick={onLinkChoice}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
              <path d="M9 18c-4.51 2-5-2-7-2" />
            </svg>
          </Link>
          <ThemeToggle />
        </div>
        <Link
          href="/install"
          className="header-install"
          aria-current={pathname === "/install" ? "page" : undefined}
          onClick={onLinkChoice}
        >
          Install
        </Link>
      </div>
    </header>
  );
}
