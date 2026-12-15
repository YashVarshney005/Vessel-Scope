import React from "react";
import TopNav from "./components/TopNav";
import KidneyStory from "./components/KidneyStory";
import StoryPanels from "./components/StoryPanels";
import MarkingWorkspace from "./components/MarkingWorkspace";
import SiteFooter from "./components/SiteFooter";

export default function App() {
  return (
    <div className="app-shell">
      <TopNav />

      <main>
        {/* Sections 1-3: Hero (3D Kidney), Into the tissue, Vessels appear */}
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
  );
}
