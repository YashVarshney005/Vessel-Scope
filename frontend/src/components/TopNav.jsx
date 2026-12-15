import React, { useEffect, useRef, useState } from "react";
import { ChevronDown, ExternalLink, Moon, Sun } from "lucide-react";

const SECTIONS = [
  { id: "hero", label: "1. Kidney Hero" },
  { id: "tissue", label: "2. Into the tissue" },
  { id: "vessels", label: "3. Vessels appear" },
  { id: "what-we-do", label: "4. What we do" },
  { id: "how-it-works", label: "5. How it works" },
  { id: "limits", label: "6. Limits & scope" },
  { id: "tool", label: "7. Marking tool" },
  { id: "footer", label: "8. Credits & model details" },
];

export default function TopNav({ theme, onToggleTheme }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    const onDocClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const jumpTo = (id) => {
    setMenuOpen(false);
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const isDark = theme === "dark";

  return (
    <header className="topbar">
      <a href="#hero" className="brand brand-link">
        <span className="brand-dot" aria-hidden="true" />
        <span className="brand-name">VesselScope</span>
        <span className="brand-tag">HuBMAP Kidney PAS Microvasculature</span>
      </a>

      <nav className="topbar-actions" aria-label="Primary navigation">
        <button
          type="button"
          className="theme-toggle-btn"
          onClick={onToggleTheme}
          aria-pressed={isDark}
          aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
          title={isDark ? "Switch to light mode" : "Switch to dark mode"}
        >
          {isDark ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
          <span>{isDark ? "Light" : "Dark"}</span>
        </button>

        <a
          href="https://github.com/YashVarshney005/Vessel-Scope"
          target="_blank"
          rel="noreferrer"
          className="nav-gh-link"
        >
          <span>GitHub</span>
          <ExternalLink size={13} aria-hidden="true" />
        </a>

        <a href="#tool" className="skip-intro-link">
          Skip intro
        </a>

        <div className="nav-dropdown" ref={menuRef}>
          <button
            type="button"
            className="nav-menu-btn"
            aria-expanded={menuOpen}
            aria-haspopup="true"
            onClick={() => setMenuOpen((v) => !v)}
          >
            <span>Sections</span>
            <ChevronDown size={15} className={menuOpen ? "rotated" : ""} aria-hidden="true" />
          </button>

          {menuOpen && (
            <ul className="nav-menu-list" role="menu">
              {SECTIONS.map((s) => (
                <li key={s.id} role="none">
                  <button
                    type="button"
                    role="menuitem"
                    className="nav-menu-item"
                    onClick={() => jumpTo(s.id)}
                  >
                    {s.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </nav>
    </header>
  );
}
