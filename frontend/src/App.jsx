import React, { useEffect, useState } from "react";
import TopNav from "./components/TopNav";
import KidneyStory from "./components/KidneyStory";
import StoryPanels from "./components/StoryPanels";
import MarkingWorkspace from "./components/MarkingWorkspace";
import SiteFooter from "./components/SiteFooter";

function getInitialTheme() {
  if (typeof window === "undefined") return "light";
  try {
    const saved = window.localStorage.getItem("vesselscope-theme");
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // ignore storage errors
  }
  return "light";
}

export default function App() {
  const [theme, setTheme] = useState(getInitialTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem("vesselscope-theme", theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const toggleTheme = () => setTheme((t) => (t === "dark" ? "light" : "dark"));

  return (
    <div className="app-shell">
      <div className="page-bg-photo" aria-hidden="true" />
      <div className="page-bg-overlay" aria-hidden="true" />

      <div className="app-foreground">
        <TopNav theme={theme} onToggleTheme={toggleTheme} />

        <main>
          {/* Sections 1-3: Each section renders its image right where the user scrolls */}
          <KidneyStory />

          {/* Sections 4-6: What we do, How it works, Limits */}
          <StoryPanels />

          {/* Section 7: Interactive Marking Tool */}
          <div className="main-content tool-band" id="tool">
            <div className="workspace-intro">
              <h2>Kidney Blood-Vessel Marking</h2>
              <p>
                Upload a 512 × 512 PAS-stained kidney histology tile (or try a HuBMAP sample below) to outline capillaries, arterioles, and venules.
              </p>
            </div>

            <MarkingWorkspace />
          </div>
        </main>

        {/* Section 8: Footer */}
        <SiteFooter />
      </div>
    </div>
  );
}
